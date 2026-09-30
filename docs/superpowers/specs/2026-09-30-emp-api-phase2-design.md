# emp-api phase 2 — real database, LINE, and HTML API docs

Status: approved in conversation · Date: 2026-09-30 · Builds on `2026-09-30-emp-api-design.md`

## Goals

1. Run emp-api and its integration tests against emp-hr's **hosted** Supabase (no Docker).
2. Port the LINE integration (link account, sign in with LINE, status/notify toggle, callback page).
3. Publish an HTML API reference (`/docs`) with request/response examples for every endpoint, and make
   it impossible to add an endpoint without documenting it.

## 1. Real database and test safety

- `.env` (git-ignored) holds the hosted Supabase URL/service-role key, the shared
  `EMPLOYEE_APP_JWT_SECRET`, and the LINE values, copied from emp-hr's `.env.local` by a command that
  never prints values. `.env.test` points at the same hosted project.
- Integration tests write and delete real rows in production data. Safeguards:
  1. `tests/setup-env.ts` refuses to run against a non-local host unless `ALLOW_REAL_DB_TESTS=yes`
     is set (replaces the localhost-only guard). The flag lives in the git-ignored `.env.test`
     (loaded with `override: true`, so an exported shell variable cannot redirect the target), which
     means every vitest run writes to the hosted DB by design; the guard prints the Supabase host
     (not keys) at start.
  2. Every seeded row carries the marker `__emp-api-test__`: `people.last_name` for employees and a
     name prefix for `leave_types`.
  3. Cleanup deletes only ids the test created. A vitest `globalTeardown` then sweeps by marker
     (people with that last name and their dependents, leave types with that prefix, matching
     storage folders). `npm run test:sweep` runs the same sweep on demand for crashed runs.
  4. A read-only preflight (`npm run db:check`) verifies the tables/bucket emp-api needs exist
     (`people`, `employments`, `employee_app_sessions`, `leave_types`, `leave_balances`,
     `leave_requests`, `line_links`, `line_login_codes`, bucket `leave-attachments`) before any test
     writes.
- Known, accepted trade-offs: `createLoginCode` purges expired `line_login_codes` for everyone (as in
  emp-hr), so test runs do that to real expired (unusable) codes; do not run two test runs or
  `test:sweep` concurrently, because the sweep removes all marker rows.
- Unavoidable side effects, accepted: test employees are briefly visible in the HR system, and the
  `employee_code` sequence advances.
- Automated tests never call LINE. Outbound calls to `api.line.me` / `access.line.me` are made through
  an injectable `fetch`, stubbed in tests. Real LINE is verified manually from a phone.

## 2. LINE port

Behaviour is ported unchanged from emp-hr `lib/line.ts`, `lib/line-route.ts`,
`app/api/line/callback/route.ts`, `app/api/employee-app/line/*`, plus `loginVerifiedPerson` from
`lib/employee-auth.ts`.

| Method | Path | Auth | Success |
|---|---|---|---|
| GET | `/api/v1/line` | Bearer | 200 `{ available, linked, displayName, pictureUrl, notifyEnabled, linkedAt }` |
| PATCH | `/api/v1/line` | Bearer | 200 with the updated status (same shape as GET); body `{ notifyEnabled: boolean }`; 409 `not_linked` if not linked |
| DELETE | `/api/v1/line` | Bearer | 200 with the updated status (idempotent unlink) |
| POST | `/api/v1/line/link-start` | Bearer | 200 `{ url }` |
| POST | `/api/v1/line/login-start` | – | 200 `{ url }` |
| POST | `/api/v1/line/login-exchange` | – | 200 token pair (same shape as `/auth/login`); body `{ code }` 64 hex chars |
| GET | `/api/line/callback` | – | 200 HTML page that returns to the app via `vconnect://line/...` |

- The callback keeps emp-hr's path `/api/line/callback` (unversioned) so the LINE console only needs
  the new domain added. Both callbacks can be registered at once; the OAuth `state` is an HMAC over a
  key derived from `EMPLOYEE_APP_JWT_SECRET`, so either service verifies the other's `state`.
- Error mapping (in the emp-api envelope): `not_configured` 503, `invalid_state` 400,
  `line_failed` 502, `already_linked` 409, `not_linked` 409, `invalid_code` 401.
- `available` is false when LINE env is incomplete; `login-start`/`link-start` then answer 503.
- Login codes: 32 random bytes, only the SHA-256 stored in `line_login_codes`, 2-minute TTL, single
  use (delete-returning). Expired codes are purged when a new one is created.
- `login-exchange` also returns `invalid_code` 401 for unknown/expired/used codes, and the same
  generic `invalid_credentials` 401 if the linked employee is no longer probation/active.
- Differences from emp-hr (all hardening): a unique-index race while linking maps to `already_linked`;
  a validly signed `state` with a `null` payload is `invalid_state`; `login-exchange` has its own
  failed-attempt rate limiter; the callback is rate limited per IP (HTML 429 page).
- Known limitations inherited from emp-hr, NOT fixed here (need a protocol/schema decision): a link
  `state` is reusable within its 10-minute life and not bound to the browser; the login code travels
  through the `vconnect://` custom scheme without PKCE.
- Not ported: `notifyPerson` (LINE push). No emp-api endpoint triggers a notification yet; it is added
  with the first domain that needs it.
- Env (optional group; all four required together to enable LINE): `LINE_LOGIN_CHANNEL_ID`,
  `LINE_LOGIN_CHANNEL_SECRET`, `APP_PUBLIC_BASE_URL` (public https origin of **emp-api**, no trailing
  slash), `LINE_MESSAGING_ACCESS_TOKEN` (optional).
- Manual steps outside the code: deploy emp-api at a public https URL, set `APP_PUBLIC_BASE_URL`, and
  add `<url>/api/line/callback` to the LINE Login channel.

## 3. HTML API documentation

- **Single source of truth.** Routes are registered through
  `documented(router).<method>(path, doc, ...handlers)`. It registers the Express route and records
  the doc in a registry, so an undocumented route cannot exist.
- `doc` fields: `tag` (auth | leave | line), `summary`, `description?`, `auth: "none" | "bearer"`,
  `request?: { headers?, params?, query?, body?: { contentType, example } }`,
  `responses: { status, description, example? }[]` (success plus each error the endpoint can return).
  Examples are hand-written fictional data — never real employees, tokens or secrets.
- **Rendering.** `GET /docs` returns one self-contained HTML page (no external assets; light/dark;
  grouped by tag; per endpoint: method + full path, auth, request example incl. a copyable `curl`,
  every response with status and JSON). `npm run docs:build` writes the same HTML to `docs/api.html`
  (committed). `DOCS_ENABLED=false` disables `/docs` (default enabled).
- **Enforcement (tests).** (a) No `router.get|post|put|patch|delete(` calls in `src/modules/**`
  outside the `documented` helper. (b) Every registry entry has at least one 2xx response and, unless
  `auth: none`, a 401 response; every non-204 example is a valid envelope
  (`{success, data|error, meta}`); documented paths are unique. (c) `/docs` renders every registry
  entry (method+path present in HTML). (d) `docs/api.html` equals the freshly rendered HTML.
- **Process rule** (in emp-api `AGENTS.md`): adding or changing an endpoint requires updating its
  `doc`, running `npm run docs:build`, and committing `docs/api.html`.
- The 9 existing phase-1 endpoints are documented in this phase.

## Out of scope

Deployment/hosting, LINE push notifications, remaining domains (attendance, expense, repair, fuel,
vehicle, payslips, profile), changing LINE console settings, removing anything from emp-hr.
