# emp-api — remaining modules (phase 3)

Status: approved by the user ("เติมให้ครบทุก module") · Date: 2026-10-01
Builds on: `2026-09-30-emp-api-design.md` (phase 1), `2026-09-30-emp-api-phase2-design.md` (real DB, LINE, docs).

## Goal

Port every remaining Employee App domain from emp-hr (`app/api/employee-app/**`, logic in `lib/**`) to
emp-api, with identical business behaviour, the emp-api response envelope, tests against the hosted DB
(marker scheme), and documented endpoints (`documented()` + `docs/api.html`).

## Shared rules for every domain (each agent reads this)

**Parity.** emp-hr is authoritative. Read the route handlers in `app/api/employee-app/<domain>/**` and
the `lib/` modules they call. Preserve: request shape (snake_case vs camelCase exactly as emp-hr),
response payload field names/casing (the JSON inside `data`), status semantics, error `code` values
and Thai messages, validation rules, ordering, limits, storage paths/bucket names, signed-URL TTLs,
multipart field names. Differences allowed only when emp-hr returns a 500 for a client mistake (make it
4xx) or for hardening; each is listed in the report and in the phase spec "Deliberate differences".
Admin-side functions in the same lib files (list-for-admin, decide, upload-by-admin, reports) are NOT
ported. `notifyPerson` (LINE push) is called only on admin-side paths; do not port it.

**Structure.** `src/modules/<domain>/{routes,service,schema,...}.ts`, routes registered only via
`documented(router, basePath)`; docs in `src/docs/entries/<domain>.ts` (add the tag to `EndpointDoc.tag`
and the renderer's tag list/labels); mount in `src/app.ts` under `/api/v1/<domain>`. Reuse existing
helpers (`requireAuth`/`personIdOf`, `validateBody/Params`, `sendOk/sendNoContent`, `AppError`
subclasses, multer `optionalAttachment`-style upload handling, attachment validation helpers) — extract
a shared helper instead of copying when a second domain needs it. Domain errors extend `AppError`
with the same statuses emp-hr maps.

**Docs.** Every endpoint gets an entry with a request example and every response status it can return,
fictional data only. Add each new documented error example to the docs-examples test where it can be
triggered without writing data. Run `npm run docs:build` and commit `docs/api.html`. The route-stack
enforcement test must stay green.

**Tests (hosted production DB — be careful).**
- All rows a test creates must be marker-owned: people via `last_name = __emp-api-test__`; other
  tables via a marker-prefixed name/code/notes field or via FK to a marker person/record. Extend
  `tests/helpers/seed.ts` with helpers for the domain's tables and its cleanup, and extend
  `scripts/sweep-lib.ts` (+ its unit test that proves every delete is marker-derived) so a crashed run
  is fully swept. Storage objects created by tests must be removed by cleanup and sweep.
- Before writing tests for a table, READ its migration(s) in
  `/Users/mckazine/Desktop/emp-hr/supabase/migrations` for FKs, `on delete` rules, triggers (audit logs,
  append-only rules, sequence/code generators) and RLS. If test rows cannot be fully removed (append-only
  audit, restrictive FKs, triggers that forbid delete), STOP that part and report `BLOCKED` with the
  exact table/rule — never disable triggers, never alter schema, never leave junk behind, never delete
  or update a row you did not create.
- Real data exists in production (and may change): never assume empty tables; assert on your own rows
  only; do not modify shared config/reference rows (company settings, worksites, leave/expense/repair
  types, fuel types, vehicles, depots that are not yours). When a domain needs reference rows (e.g. an
  expense category, a worksite), create marker-named ones for the test rather than relying on real ones.
- No real external calls (LINE, maps). Time-sensitive logic (attendance windows, dates) must be
  deterministic: inject clocks or choose inputs independent of "now" wherever emp-hr's code allows; read
  how emp-hr's own tests do it (`/Users/mckazine/Desktop/emp-hr/tests/integration/*`) and mirror their
  cases — each emp-hr integration test file for the domain is a checklist of behaviours to cover
  (port the cases, adapt to HTTP + marker data).
- Never print secrets/real personal data. Do not modify emp-hr. Counts before/after via
  `npm run -s db:check` (extend `scripts/db-check-lib.ts` with the domain's tables) must match for
  pre-existing real rows; marker rows must be 0 after each run (`npm run -s test:sweep -- --count`).

**Definition of done per domain.** Typecheck, build, docs:build (committed), full `npx vitest run` twice
green, sweep count 0, db:check unchanged for real rows, `git status` clean, commits with trailer
`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. The agent reports endpoints ported,
deviations, anything BLOCKED, and the list of emp-hr integration test cases it covered vs skipped (with
reason).

## Domains and order (sequential; they share app.ts, seed, sweep, docs)

1. **profile, home, stats** — `profile` GET/PATCH (avatar upload via avatar-storage), `home` GET,
   `stats` GET. Sources: `lib/employee-profile.ts`, `lib/employee-stats.ts`, `lib/avatar-storage.ts`,
   routes `home`, `stats`, `profile`. Tests: emp-hr `employee-profile*.test.ts`, `employee-stats*`.
2. **attendance** — worksites (GET), today, history, clock-in, clock-out, photos (POST). Sources:
   `lib/attendance.ts`, `attendance-geo.ts`, `attendance-photos.ts`, `worksites.ts` (employee-facing
   reads only). Tests: emp-hr `attendance*.test.ts`. Marker worksites needed.
3. **vehicle + repair** — `vehicle/mine`; repair types, vehicles, requests (GET/POST), photos, cancel.
   Sources: `lib/my-vehicle.ts`, `vehicles.ts`/`vehicle-catalog.ts` (only what employee paths use),
   `repairs.ts` (employee side), `repair-photos.ts`, `repair-types.ts` (read), `repair-route.ts`.
4. **expense** — categories, claims (GET/POST), photos, claim cancel. Sources: `lib/expenses.ts`
   (employee side), `expense-photos.ts`, `expense-categories.ts` (read), `expense-route.ts`.
5. **payslips** — list, download. Sources: `lib/payslips.ts` (employee side), `payslip-storage.ts`.
   Payslips are uploaded by admins; tests need a marker payslip row + a marker storage object created
   directly via the service-role client in the seed helper.
6. **fuel** — my-depots, depots, vehicles, transfer-sources, transfers (GET/POST), depot-receipts
   (GET/POST), issues (GET/POST), photos. Sources: `lib/fuel/app-*.ts`, `access.ts`, `errors.ts`,
   `dates.ts`, `attachments.ts`, `attachment-path.ts`, `consumption.ts` and whatever they import
   (employee-app paths only). Tests: emp-hr `fuel-app*.test.ts`, `fuel-helpers.ts`. Read ADR-0010..0013
   in `docs/adr/`: derived balances, keepers, transfers. Highest risk for undeletable rows (audit log).

After all six: a final whole-project reviewer pass (spec parity per domain, real-DB safety, docs
completeness, security), then fixes.

## Deliberate differences (by domain)

Beyond the emp-api envelope (`{ success, data | error, meta }`) that every domain uses.

### 1. profile, home, stats

- **Profile validation errors** (`invalid_emergency_contact_name`, `invalid_emergency_contact_phone`,
  `invalid_avatar`, all still 400 with emp-hr's Thai messages): the form field is in `error.details[0].field`
  (emp-api's field-error shape) instead of emp-hr's top-level `error.field`.
- **`PATCH /profile` with a body that is not a form** (JSON, no body) or a malformed multipart body: 400
  `invalid_request` (emp-hr's `request.formData()` threw → 500). multipart/form-data and
  application/x-www-form-urlencoded are both accepted, as in emp-hr. More than 10 files in one request → 400.
- **Avatar over 5 MB** is rejected while the multipart body is parsed (same 400 `invalid_avatar`, same message),
  so an emergency contact sent in the same request is no longer written first; a file that is both too large and
  not an image gets the size message instead of the type message.
- **`GET /home`** takes its clock from `createApp({ now })` (defaults to real time) so tests can pin "today" and
  the current month; no behaviour change.
- Kept as in emp-hr (not changed): `PATCH /profile` for a person with no Employment writes the allowed fields
  and then answers 500; `GET /stats` without `month` answers 400 `invalid_month`; a repeated `month` uses the first.
- Read-only helpers for later domains live in emp-api `src/modules/shared/` (attendance today/history,
  payslip list, my repairs, my expenses, fuel depots/kept depots/vehicles/month history + summary, Bangkok dates,
  batch URL signing). Reuse them; do not copy.

### 2. attendance

- **Field in 400s**: every `invalid_request` from clock-in/out, history and photos (emp-hr's Thai messages unchanged)
  names the field in `error.details[0].field` (`latitude`/`longitude`, `photo_path`, `worksite_id`, `from`/`to`,
  `photo`, `body`).
- **Clock-in/out body parsing** (Express `express.json()` instead of `request.json()`): a body sent without a JSON
  content type, a malformed body, and a JSON primitive or `null` → 400 `invalid_json` (emp-hr parsed any content
  type; `null` gave 500, a number/string gave 400 `invalid_request`). An empty body *with* `Content-Type:
  application/json` parses as `{}` → 400 `invalid_request` (coordinates) instead of `invalid_json`. No body at all →
  `invalid_json`, as in emp-hr.
- **`GET /attendance/history`**: `from`/`to` must be real `YYYY-MM-DD` dates, else 400 `invalid_request`
  ("วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD"). emp-hr passed them to the database (bad → 500; loose forms such as
  `2026-3-1` were accepted). Absent/empty = no bound and a repeated param uses the first, as in emp-hr.
- **`POST /attendance/photos`**: a photo over 5 MB is rejected while the multipart body is parsed (same 422
  `invalid_photo`, same message), so an oversized non-image gets the size message rather than the type message.
  Another file field over 5 MB, more than 10 files, or a broken multipart body → 400 `invalid_request`. The first
  *file* named `photo` is used (emp-hr took the field's first value, even a text one). Non-form body → 400 with
  emp-hr's multipart message; urlencoded → 400 "กรุณาแนบรูปถ่าย", as in emp-hr.
- **Clock**: `GET /today`, clock-in (`work_date`, `clock_in_at`) and clock-out (`clock_out_at`, `updated_at`) take
  their time from `createApp({ now })` (real time by default) so tests pin dates; no behaviour change. The clock-out
  update is additionally filtered by the caller's `person_id` (hardening only).
- Not ported: admin attendance (`lib/attendance-admin*`), admin worksite CRUD in `lib/worksites.ts` (the employee
  picker is `listSelectableWorksites` in `lib/attendance.ts`).
- Reusable for later domains: `parseMultipart()` in emp-api `src/http/middleware/multipart.ts` (multer memory
  storage, size cap, limit/framing errors → 4xx; profile uses it too); `createTestData().worksite({...})` with
  location/radius/enforce/active options and `employee({ homeWorksiteId })`; `TEST_SITE` (open-Pacific test
  coordinates, enforced radius, so real employees can never clock in at a test site).
