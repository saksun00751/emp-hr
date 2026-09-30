# emp-api — standalone REST API for the mobile app (phase 1)

Status: draft for review · Date: 2026-09-30

## Goal

Split the Employee App's API out of emp-hr (`app/api/employee-app/*`, ~40 routes) into a separate
Node.js + Express + TypeScript service at `~/Desktop/emp-api`. It uses the **same Supabase database**
as emp-hr and returns a consistent set of success and error responses.

Business logic from `lib/*.ts` is **re-implemented in emp-api** (not shared via a package, not
proxied). emp-hr keeps its existing routes until the mobile app has migrated; removing them is out
of scope here.

## Phasing

Ten domains exist (auth, attendance, leave, expense, repair, fuel, vehicle, payslips, profile, LINE).
Phase 1 (this spec): project skeleton + **auth** + **leave**. Remaining domains are later specs, each
added as a new `src/modules/<domain>` without touching existing modules.

## Stack

- Node + Express + TypeScript
- `@supabase/supabase-js` with the service-role key and URL shared with emp-hr (no schema changes,
  no migrations in emp-api)
- `jose` (HS256) for tokens, `bcryptjs` for password hashes, `zod` for validation, `multer` (memory
  storage) for uploads, `express-rate-limit` for login/refresh
- Tests: vitest + supertest

### Environment

| Var | Notes |
|---|---|
| `SUPABASE_URL` | same project as emp-hr (`NEXT_PUBLIC_SUPABASE_URL` value) |
| `SUPABASE_SERVICE_ROLE_KEY` | server-only |
| `EMPLOYEE_APP_JWT_SECRET` | **same value as emp-hr** so tokens are valid on both services during migration (ADR-0009: issuer `emp-hr`, audience `emp-app`, HS256, 30 min access TTL) |
| `PORT` | default 4000 |

`config/env.ts` validates with zod and fails fast on startup.

## Structure

```
src/
  config/env.ts
  db/supabase.ts                 # single service-role client
  http/
    response.ts                  # ok(), created(), noContent(), list()
    errors.ts                    # AppError + subclasses
    middleware/                  # requestId, requireAuth, validate, rateLimit, notFound, errorHandler
  modules/
    auth/    routes.ts service.ts schema.ts credentials.ts tokens.ts
    leave/   routes.ts service.ts schema.ts attachments.ts
  app.ts                         # builds the Express app (used by tests)
  server.ts                      # listens
tests/
```

Each module: routes (HTTP only) → service (business logic + DB). Services never touch `req`/`res`.

## Response contract

Success:

- 200/201: `{ "success": true, "data": <payload>, "meta": { "requestId": "…" } }`
- Lists add `meta.pagination: { page, limit, total }` where the endpoint paginates (none in phase 1;
  leave lists stay unpaginated as today).
- 204: empty body (logout, change-password).

Error:

```json
{ "success": false,
  "error": { "code": "insufficient_balance", "message": "โควตาวันลาคงเหลือไม่เพียงพอ", "details": [] },
  "meta": { "requestId": "…" } }
```

`details` is present only for `invalid_request` (zod issues as `{ field, message }`).
Messages stay in Thai; `code` values keep emp-hr's names. Envelope only *adds* fields
(`success`, `meta`) — `data` and `error.code/message` are where the current app already reads them.

| Status | Codes |
|---|---|
| 400 | `invalid_json`, `invalid_request` |
| 401 | `missing_token`, `invalid_token`, `invalid_subject`, `invalid_credentials`, `invalid_refresh_token` |
| 404 | `not_found` (unknown route) |
| 422 | `insufficient_balance`, `not_pending`, `invalid_password`, `invalid_attachment` |
| 429 | `rate_limited` |
| 500 | `internal_error` (generic message; stack and cause logged server-side with `requestId`, never returned) |

Unknown thrown errors → 500. Malformed JSON body → 400 `invalid_json`.

## Endpoints (prefix `/api/v1`)

| Method | Path | Auth | Success |
|---|---|---|---|
| POST | `/auth/login` | – | 200 `{ access_token, refresh_token, expires_in, must_change_password }` (rate limited) |
| POST | `/auth/refresh` | – | 200 same shape; refresh token rotated (rate limited) |
| POST | `/auth/logout` | – | 204; idempotent, never reveals whether the token existed |
| POST | `/auth/change-password` | Bearer | 204 |
| GET | `/leave/types` | Bearer | 200 `[{ id, name }]` active types, name asc |
| GET | `/leave/balance` | Bearer | 200 `[{ leaveTypeId, leaveTypeName, remainingDays }]` |
| GET | `/leave/requests` | Bearer | 200 list, newest first |
| POST | `/leave/requests` | Bearer | 201; JSON or multipart (file field `attachment`) |
| POST | `/leave/requests/:id/cancel` | Bearer | 200 updated request |

Auth payload field names are snake_case (as today); leave payloads are camelCase exactly as
`toLeaveRequest` returns today: `id, leaveTypeId, leaveTypeName, startDate, endDate, reason,
attachmentUrl, status, decisionNote, decidedAt, createdAt`. Request bodies keep today's snake_case
(`leave_type_id, start_date, end_date, reason`; `new_password`; `refresh_token`; `phone`; `password`).
`attachmentUrl` is a fresh 1-hour signed URL from the private `leave-attachments` bucket.

There is no `GET /leave/requests/:id` in emp-hr today, so none is added.

## Behaviour ported from emp-hr

**Auth** (`lib/employee-auth.ts`, `lib/employee-app-auth.ts`, `lib/employee-credentials.ts`)

- Login: normalise phone → `people.app_username`, `anonymized_at IS NULL`, bcrypt compare, then
  `employments.status ∈ {probation, active}`. Every failure returns the same `invalid_credentials`
  (no enumeration).
- Session: insert `employee_app_sessions` with SHA-256 hash of a 32-byte random refresh token,
  30-day expiry. Plaintext refresh token is never stored.
- Refresh: lookup by hash; reject if missing/revoked/expired; re-check employment on every refresh
  and revoke the session if no longer active; rotate the hash and expiry in place (old value becomes
  unusable).
- Logout: set `revoked_at` where hash matches and not yet revoked.
- Change password: validate + hash via credential helpers, set `app_password_hash`, clear
  `app_must_change_password`, scoped to the `person_id` from the token only.
- Access token: `sub = person_id` (UUID-checked), verified on every protected route; identity is
  never read from the body.
- `must_change_password` is returned as a flag only; the server does not block other endpoints
  (unchanged from today, so the current app is not broken).

**Leave** (`lib/leave.ts`, `lib/leave-attachments.ts`)

- Submit: read `leave_balances` for (person, type); days = inclusive day count; if no row or
  `remaining_days < days` → 422 `insufficient_balance`. Only then upload the attachment (so a
  rejected request leaves no orphan file), then insert `leave_requests`. The check is read-then-check
  by design; the authoritative race-safe check is `decide_leave_request` at approval (admin side,
  stays in emp-hr).
- Attachment: JPG/PNG/WEBP/PDF, 1 byte–10 MB, stored at `<personId>/<uuid>.<ext>`.
  Violations now return 422 `invalid_attachment` (emp-hr currently surfaces these as 500).
- Cancel: single `UPDATE … WHERE id AND person_id AND status='pending'`; zero rows → 422
  `not_pending` (covers not found, someone else's request, and already decided).

## Deliberate differences from emp-hr

1. Envelope adds `success` and `meta.requestId`.
2. `/api/v1` prefix.
3. zod validation with field `details`; new checks: `start_date`/`end_date` are `YYYY-MM-DD` and
   `end_date >= start_date` (today bad dates produce nonsense day counts); `leave_type_id` and the
   cancel `:id` must be UUIDs (today a malformed id reaches Postgres and returns 500) → 400.
4. Rate limiting per IP → 429. `/auth/login` counts only failed attempts (default 20 per 15 min);
   `/auth/refresh` has its own budget of 10x that, so many app users behind one NAT are not locked out.
5. Invalid attachment → 422 instead of 500. Oversized JSON body → 413 `payload_too_large`; other
   malformed bodies (bad multipart, unsupported charset) → 400 instead of 500.
6. `reason` is trimmed and a whitespace-only reason is rejected (emp-hr stores it untrimmed).
7. 401 token messages (`missing_token`, `invalid_token`, `invalid_subject`) are Thai; codes unchanged.
8. Body parsing runs before auth, so a malformed JSON body without a token gets 400 `invalid_json`
   (emp-hr returned 401). A file over 10 MB is rejected before the balance check.
9. A multipart file field with any name other than `attachment` → 400 (emp-hr ignored it).
10. Refresh-token rotation is atomic (a token can be redeemed once even under concurrent requests),
    and login does equal bcrypt work for unknown phones to avoid timing-based phone enumeration.
11. Extra env vars: `TRUST_PROXY`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS`.
12. `response.ts` exposes `sendOk` / `sendNoContent` / `sendError` (201 via `sendOk(res, data, { status: 201 })`).

## Out of scope for phase 1

Attendance, expense, repair, fuel, vehicle, payslips, profile, LINE endpoints; leave admin side
(`listPendingRequests`, `decide`); removing routes from emp-hr; deployment config.
The LINE push (`notifyPerson`) that `lib/leave.ts` imports is not called from the employee-side
submit/cancel paths reviewed here, so no hook is needed; if the plan's code read finds a call, it is
recorded there as a stub.

## Testing

- Unit: response helpers; error handler (each error class → status/code, 500 leaks no stack);
  `requireAuth` (missing/malformed/expired/wrong-audience token, non-UUID sub); zod schemas.
- Integration (supertest against `createApp()`, real local Supabase from emp-hr's `supabase start`,
  seeded test person/employments/leave rows, cleaned up after): login success/wrong password/unknown
  phone/inactive employee all indistinguishable; refresh rotates and old token then fails; refresh
  revokes when employee becomes inactive; logout then refresh fails; change-password clears flag;
  leave list/balance/types; submit ok (JSON and multipart), submit over balance → 422 with no file
  uploaded, bad attachment → 422; cancel ok, cancel twice → 422, cancel another person's → 422;
  every protected route → 401 without token; login rate limit → 429.
- Compatibility: a token minted by emp-hr's `signEmployeeAppAccessToken` is accepted by emp-api and
  vice versa.

## Notes

- `.env.local.example` in emp-hr contains what look like real LINE channel secrets/access token.
  Separate from this work: rotate them and replace with placeholders. emp-api's `.env.example` will
  use placeholders only, and `.env` is git-ignored.
- emp-api is initialised as its own git repo when implementation starts.
