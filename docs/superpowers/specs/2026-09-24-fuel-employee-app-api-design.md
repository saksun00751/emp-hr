# Fuel — Employee App API and vConnect fuel screen

Date: 2026-09-24
Builds on: `2026-09-24-fuel-depot-rebuild-design.md` (Fuel Depots, Receipts, Issues).
Apps: emp-hr (Next.js, this repo) and vConnect (Android/Compose, `/Users/mckazine/Desktop/Claude_Design/vconnect`, not a git repo).

## Decisions (confirmed by the user)

1. **Vehicles:** an employee may fuel any active company vehicle. The app defaults to the vehicle assigned to them and lets them change it.
2. **Meters and photos:** store meter before/after on the issue and up to 3 evidence photos. Litres must equal `meter_after − meter_before`.
3. **Confirmation:** none. An app-recorded issue is final at once (edit/delete stays a back-office action with audit). The app drops the "รอผู้คุมยืนยัน/ยืนยันแล้ว" pill and the "ผู้จ่ายน้ำมัน/ผู้ควบคุม" field.
4. **Depot picker:** one list of active depots. No "หัวจ่ายบริษัท | รถขนน้ำมัน" cards (the backend has no tanker concept). The employee picks the depot **first**.

## Server: database (new migration `20260925120000_fuel_app_issues.sql`)

The migration `20260925090000` is committed but not yet pushed, so this is a separate, later migration.

```sql
alter table public.fuel_issues
  add column meter_before numeric(12,2),
  add column meter_after  numeric(12,2),
  add column extra_photo_paths text[] not null default '{}',   -- photos 2 and 3; photo 1 stays in photo_path
  add column recorded_via text not null default 'admin' check (recorded_via in ('admin','app')),
  add column created_by_person uuid references public.people(id) on delete set null,
  add column client_request_id uuid;
create unique index fuel_issues_client_request_id_key on public.fuel_issues (client_request_id) where client_request_id is not null;
alter table public.fuel_issues add constraint fuel_issues_meters_check
  check ((meter_before is null and meter_after is null)
      or (meter_before is not null and meter_after is not null and meter_after > meter_before
          and litres = round(meter_after - meter_before, 2)));
alter table public.fuel_issues add constraint fuel_issues_extra_photos_max check (cardinality(extra_photo_paths) <= 2);

alter table public.fuel_audit_log add column changed_by_person uuid references public.people(id) on delete set null;
```

- `fuel_set_actor(p_actor uuid, p_person uuid default null)` also sets `fuel.actor_person_id`; `fuel_audit()` writes it to `changed_by_person`. Recreate both functions (`create or replace`, keeping the old one-argument call working through the default).
- `fuel_save_issue` gains `p_meter_before numeric default null, p_meter_after numeric default null, p_extra_photo_paths text[] default '{}', p_via text default 'admin', p_person_actor uuid default null, p_client_request_id uuid default null`. Drop the old 10-argument signature (and its grants) and create the new one; re-apply `revoke ... from public, anon, authenticated` and `grant execute ... to service_role` for the new signature.
- Idempotency: when `p_client_request_id` is not null and a row with it already exists (and `p_id` is null), return that row's id without changing anything. Because the check happens after the depot lock, two concurrent retries cannot both insert.
- The existing admin path (`lib/fuel/issues.ts` `saveIssue`) keeps working unchanged (all new arguments default). It must still pass its tests.
- The employee-facing rules (odometer greater than the previous one, at least one photo, photo ownership) live in TypeScript, not SQL, so the back office stays flexible.

## Server: API (`app/api/employee-app/fuel/*`)

Same conventions as the other Employee App routes: `requireEmployeeApp(request)` for the person id, `export const runtime = "nodejs"`, success `{ "data": ... }`, error `{ "error": { "code", "message" } }`, Thai messages. Requests are snake_case, responses are camelCase (like attendance).

| Method + path | Purpose |
|---|---|
| `GET /fuel/depots` | Active depots, for the picker |
| `GET /fuel/vehicles` | Active vehicles, for the picker |
| `POST /fuel/photos` | Upload one evidence photo (multipart `photo`) |
| `POST /fuel/issues` | Record a fuel issue |
| `GET /fuel/issues?month=YYYY-MM` | The caller's own history and monthly summary |

### `GET /fuel/depots`
```json
{ "data": [ { "id": "uuid", "name": "คลังแม่จัน", "fuelTypeName": "ดีเซล B7",
              "capacityLitres": 5000, "balanceLitres": 3420, "lowStockLitres": 500, "isLow": false } ] }
```
Sorted by name. No permission matrix (employees have none); any authenticated employee sees active depots.

### `GET /fuel/vehicles`
```json
{ "data": [ { "id": "uuid", "licensePlate": "กข 1234", "label": "กข 1234 · Isuzu D-Max",
              "isMine": true, "lastOdometer": 48210, "lastOdometerAt": "2026-09-23T03:20:00.000Z" } ] }
```
`isMine` = `vehicles.assigned_employee_id = person`. `lastOdometer` is the latest non-null odometer for that vehicle across all issues (any employee, any depot); null when none. Sorted: mine first, then by plate.

### `POST /fuel/photos`
Multipart field `photo` (JPG/PNG/WEBP, ≤ 5 MB). Stores it in the existing private bucket `fuel-attachments` at `app/<person_id>/<uuid>.<ext>` and returns `201 { "data": { "path": "...", "url": "<signed url>" } }`. Reuse the validation shape of `lib/attendance-photos.ts`. `isOwnFuelPhotoPath(personId, path)` is a pure function (unit-tested).

### `POST /fuel/issues`
```json
{ "depot_id": "uuid", "vehicle_id": "uuid", "meter_before": 12480.0, "meter_after": 12525.0,
  "odometer": 48300, "photo_paths": ["app/<person>/<uuid>.jpg", "..."], "note": "optional",
  "client_request_id": "uuid" }
```
Rules, in order (each failure → `422` with its own `code`, except 400 for malformed bodies):
- `depot_id`, `vehicle_id`, `client_request_id` are UUIDs; meters are finite numbers; `note` ≤ 500 chars. → `400 invalid_request`
- `meter_after > meter_before` → `422 meter_not_increasing` "มิเตอร์หลังต้องมากกว่ามิเตอร์ก่อนเติม"
- `litres = round(meter_after − meter_before, 2)` (computed server side; the client never sends litres)
- 1 to 3 `photo_paths`, each `isOwnFuelPhotoPath(person, path)` → else `422 photo_required` / `photo_not_found`
- `odometer`, when given, must be greater than the vehicle's `lastOdometer` → `422 odometer_not_increasing` "เลขไมล์ต้องมากกว่าครั้งก่อน (48,210 กม.)"
- Everything else is enforced by `fuel_save_issue`: depot active, vehicle active, stock and capacity → `FuelError` codes (`FUEL_INSUFFICIENT` … ) mapped to `422` with the Thai message from `lib/fuel/errors.ts`.
- `issued_at = now()` (server time). `employee_id = person`. `recorded_via = 'app'`, `created_by_person = person`, `created_by` null.
- Idempotent on `client_request_id`: a retry returns the original record with `200` instead of `201`, without deducting again.

Success `201 { "data": <FuelIssueRecord> }` (shape below).

### `GET /fuel/issues?month=YYYY-MM`
Default month = current Bangkok month. Only issues where `employee_id = person`. Newest first.
```json
{ "data": {
  "month": "2026-09",
  "summary": { "totalLitres": 186, "count": 6, "distanceKm": 1540, "kmPerLitre": 9.8,
               "daily": [0, 38, 0, ...],            // one number per calendar day of the month
               "byDepot": [ { "depotId": "uuid", "depotName": "คลังแม่จัน", "count": 4, "litres": 124 } ] },
  "items": [ <FuelIssueRecord> ] } }
```
`FuelIssueRecord`:
```json
{ "id": "uuid", "issuedAt": "ISO", "depotId": "uuid", "depotName": "คลังแม่จัน", "fuelTypeName": "ดีเซล B7",
  "vehicleId": "uuid", "licensePlate": "กข 1234", "litres": 45, "meterBefore": 12480, "meterAfter": 12525,
  "odometer": 48300, "photoUrls": ["<signed url>"], "note": null }
```
`distanceKm` = Σ(odometer − previous odometer of the same vehicle) over issues in the month that have an odometer and a previous one (reuse `computeConsumption`); `kmPerLitre` = distanceKm ÷ litres of those same issues, rounded to 1 decimal, null when distanceKm is 0. There is deliberately **no price or amount anywhere** in these responses.

## Server: code layout

- `lib/fuel/app-photos.ts` — upload, `isOwnFuelPhotoPath`, signing.
- `lib/fuel/app-issues.ts` — `listAppDepots`, `listAppVehicles`, `createAppIssue` (rules above, idempotency, error mapping), `listAppHistory` + pure `buildMonthSummary`.
- `lib/fuel/app-errors.ts` — `AppFuelError(code, message)`; maps `FuelError` and the app rules to HTTP status/codes.
- `app/api/employee-app/fuel/{depots,vehicles,photos,issues}/route.ts` — thin handlers (auth, parse, call lib, map errors).
- Tests: `tests/unit/fuel-app-photos.test.ts`, `tests/unit/fuel-app-summary.test.ts`; `tests/integration/fuel-app.test.ts` (lib: depot/vehicle lists, create success and each rule, idempotent retry, concurrent overdraw, history/summary, audit `changed_by_person`); `tests/integration/fuel-app-routes.test.ts` (HTTP contract: 401 without token, 400/422 shapes, 201 vs 200 on retry).
- Docs: extend `CONTEXT.md` (Fuel Issue: `recorded_via`, meters, photos), add ADR-0011 "Employees record fuel issues through the Employee App", note in ADR-0010 that ADR-0011 supersedes its "back-office only" assumption.

## App (vConnect)

- `data/remote/ApiModels.kt`: `FuelDepot`, `FuelVehicle`, `FuelIssueRecord`, `FuelMonthSummary`, `FuelDepotTotal`, `FuelHistory`, `FuelIssueRequest` (snake_case `@SerialName` for the request).
- `data/remote/EmpHrApi.kt`: `fuelDepots()`, `fuelVehicles()`, `uploadFuelPhoto(UploadFile)`, `createFuelIssue(FuelIssueRequest)`, `fuelHistory(month)`; same envelope/error handling as the other calls.
- `feature/FuelScreen.kt`: replace all sample data with a `FuelViewModel` (pattern of `LeaveViewModel`/`Load`):
  - **Step order:** 1) เลือกคลังน้ำมัน (radio list of depots: name, fuel type, remaining L, red when `isLow`; keep the "สแกน QR" link as a no-op stub) → 2) vehicle picker (default `isMine`, changeable) → 3) odometer (hint "ครั้งก่อน …" from `lastOdometer`) → 4) meter before/after → computed litres → 5) evidence photos → save.
  - Remove the `FuelSource` cards, the fake `fuelSources`, the "ผู้จ่ายน้ำมัน/ผู้ควบคุม" field, the confirmation pill, `PREV_ODOMETER`, `fuelLogs`, `fuelBars`.
  - Save is disabled until a depot is chosen. The bottom bar shows the computed litres.
  - Photos: 1 to 3 real photos (labels หน้าปัดไมล์ / มิเตอร์ก่อน / มิเตอร์หลัง), captured with the camera and compressed like `CheckInScreen` (`PhotoCompressor`), uploaded first through `uploadFuelPhoto`, then `createFuelIssue` with the returned paths. Generate `client_request_id` once per save attempt so a retry is idempotent.
  - History tab: real `FuelHistory` (summary card, daily `MiniBars`, per-depot pills, list). No price, no confirmation pill.
  - Errors from the server are shown as the message returned (`userMessage()`); keep the input on error.
- `domain/Rules.kt`: `FuelRules.check` takes the selected depot's remaining litres and the vehicle's `lastOdometer` (parameter, not a constant). Keep its behaviour and update `FuelRulesTest`.
- `test/.../EmpHrApiTest.kt`: MockWebServer tests for the five new calls (paths, headers, JSON bodies, error mapping).
- `VConnectApp.kt`/`HomeScreen.kt`/`VehicleScreen.kt`: leave navigation as is; if the home "ล่าสุด 10:20" sub-label for the fuel menu is a hardcoded sample, leave it (out of scope) but mention it in the report.
- Verify with `./gradlew testDebugUnitTest` and `./gradlew assembleDebug` (if the Android toolchain is available; otherwise say so).

## Out of scope

Admin UI changes for meters and the extra photos (the back-office ledger still shows the first photo only), QR scanning, tanker vehicles, transfers, any price/cost, push notifications, editing or deleting an issue from the app.
