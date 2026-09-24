# Fuel transfers and vehicle-linked depots

Date: 2026-09-25
Builds on: `2026-09-24-fuel-depot-rebuild-design.md`, `2026-09-24-fuel-employee-app-api-design.md`.
Reverses one earlier decision: "no transfers between depots" (ADR-0010). ADR-0012 records the change.
Apps: emp-hr (this repo) and vConnect (Android, `/Users/mckazine/Desktop/Claude_Design/vconnect`, not a git repo).

## Decisions (confirmed by the user)

1. **Link:** an admin picks a **Vehicle** on the depot form. One depot links to at most one vehicle, and one vehicle backs at most one depot. The employee holding that vehicle (Vehicle Assignment, `vehicles.assigned_employee_id`) is its keeper.
2. **Two tanks:** a depot linked to a vehicle is the truck's **cargo tank**. The vehicle's own engine tank is separate. Fuelling the truck's engine stays an ordinary **Fuel Issue** (depot → vehicle); moving fuel into the cargo tank is a **Fuel Transfer**. Nothing about issues changes.
3. **Direction (assumed default):** in the app, the keeper moves fuel **into the depot of the vehicle they hold**, from another active depot of the **same fuel type**. The destination is never sent by the client. Back-office admins may transfer between any two depots of the same fuel type, in either direction.
4. **Evidence:** like an issue: meter before/after at the source dispenser (litres = after − before, computed by the server) and 1–3 photos for app transfers.
5. **Back office:** transfers appear in the depot ledger, monthly report, audit log and CSV; admins can record, edit and delete them, with the same range checks as receipts and issues.

## Rules

- A transfer moves `litres` from `from_depot` to `to_depot` in one transaction: both depots are locked (ordered by id), both must end within `0 ≤ balance ≤ capacity`.
- `from ≠ to`; both depots active (for a new transfer, or when an edit changes a depot); both have the **same fuel type**.
- Balance = opening + received − issued + transferred in − transferred out (still derived, never stored).
- A depot with transfers cannot be deleted and its fuel type stays locked, exactly like receipts/issues.
- A vehicle linked to an **active** depot cannot be retired (unlink it first). Linking requires an active vehicle. Changing a depot's vehicle is allowed at any time (the balance stays with the depot).
- Transfers are final when recorded (no approval); edit/delete is back-office only, audited.
- Idempotent app retries via `client_request_id`, as for issues.

## Database (migration `20260925170000_fuel_transfers.sql`)

```sql
alter table public.fuel_depots add column vehicle_id uuid references public.vehicles(id) on delete restrict;
create unique index fuel_depots_vehicle_id_key on public.fuel_depots (vehicle_id) where vehicle_id is not null;

create table public.fuel_transfers (
  id uuid primary key default gen_random_uuid(),
  from_depot_id uuid not null references public.fuel_depots(id) on delete restrict,
  to_depot_id   uuid not null references public.fuel_depots(id) on delete restrict,
  transferred_at timestamptz not null,
  litres numeric(12,2) not null check (litres > 0),
  meter_before numeric(12,2), meter_after numeric(12,2),
  photo_path text, extra_photo_paths text[] not null default '{}',
  note text,
  recorded_via text not null default 'admin' check (recorded_via in ('admin','app')),
  created_by uuid references public.profiles(id) on delete set null,
  created_by_person uuid references public.people(id) on delete set null,
  client_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  constraint fuel_transfers_distinct check (from_depot_id <> to_depot_id),
  constraint fuel_transfers_meters_check check (
    (meter_before is null and meter_after is null)
    or (meter_before is not null and meter_after is not null and meter_after > meter_before
        and litres = round(meter_after - meter_before, 2))),
  constraint fuel_transfers_extra_photos_max check (cardinality(extra_photo_paths) <= 2)
);
create unique index fuel_transfers_client_request_id_key on public.fuel_transfers (client_request_id) where client_request_id is not null;
create index fuel_transfers_from_time_idx on public.fuel_transfers (from_depot_id, transferred_at);
create index fuel_transfers_to_time_idx   on public.fuel_transfers (to_depot_id, transferred_at);
```

- RLS: select for `fuel_stock:read` (same helper `has_fuel_grant`), restrictive active-account guard; no write policies (writes only through functions).
- Audit: attach `fuel_audit()` to `fuel_transfers`; extend the `fuel_audit_log` RLS `case` so `fuel_transfers` rows need `fuel_stock:read`.
- `fuel_assert_depot_in_range` and the `fuel_depot_balances` view add transfers (in/out). Recreate them; keep the view's existing columns and add `transferred_in_litres`, `transferred_out_litres`.
- New functions (service role only, same revoke/grant pattern):
  `fuel_save_transfer(p_actor uuid, p_id uuid, p_from uuid, p_to uuid, p_at timestamptz, p_litres numeric, p_meter_before numeric, p_meter_after numeric, p_photo_path text, p_extra_photo_paths text[], p_note text, p_via text, p_person_actor uuid, p_client_request_id uuid) returns uuid`
  `fuel_delete_transfer(p_actor uuid, p_id uuid)`
  Error codes (message = code, JSON detail like the others): `FUEL_SAME_DEPOT`, `FUEL_TYPE_MISMATCH`, `FUEL_DEPOT_INACTIVE` (detail depot_name), plus the existing `FUEL_INSUFFICIENT` / `FUEL_OVER_CAPACITY` / `FUEL_NOT_FOUND`. Idempotent on `client_request_id` (same approach as `fuel_save_issue`, including the unique_violation backstop).
- `fuel_save_depot` gains `p_vehicle_id uuid default null` (recreate; keep old callers working through the default): the vehicle must be active and not linked to another depot (`FUEL_VEHICLE_INACTIVE`, new `FUEL_VEHICLE_ALREADY_LINKED`).
- `fuel_delete_depot` and the fuel-type lock also count transfers.
- `prevent_vehicle_retire_with_assignment` also raises when the vehicle backs an active depot: `vehicle must be unlinked from its fuel depot before retirement`.
- `fuel_ledger`: add transfer rows as `kind = 'transfer_out'` (delta negative) and `'transfer_in'` (delta positive) in each depot's ledger, `label` = the counterparty depot name, and keep the running balance per depot. Existing columns and `file_count`/meters/`recorded_via`/`recorded_by` (the person + " (แอป)" for app rows) behave as for issues.
- `fuel_monthly_summary`: add `transferred_in_litres` and `transferred_out_litres`; `closing_balance` includes transfers (drop and recreate; the return type changes).
- `fuel_last_odometers`, issues and receipts: unchanged.

## Server API (Employee App, `app/api/employee-app/fuel/*`)

Same conventions as the other fuel routes (`requireEmployeeApp`, `{ data }` / `{ error: { code, message } }`, camelCase out, snake_case in, Thai messages, no prices).

| Method + path | Purpose |
|---|---|
| `GET /fuel/vehicle-depot` | The vehicle the caller holds that backs a depot, and that depot. `data: null` when the caller is not a keeper (this decides whether the app shows the menu). |
| `GET /fuel/transfer-sources` | Active depots the caller may take fuel from: same fuel type as their depot, excluding it. `403 not_depot_keeper` if not a keeper. |
| `POST /fuel/transfers` | Record a transfer into the caller's depot. |
| `GET /fuel/transfers?month=YYYY-MM` | Transfers the caller recorded, newest first, with a month summary. |

`GET /fuel/vehicle-depot`:
```json
{ "data": { "vehicle": { "id": "uuid", "licensePlate": "กข 1234", "label": "กข 1234 · Isuzu" },
            "depot":   { "id": "uuid", "name": "ถังบรรทุก กข 1234", "fuelTypeName": "ดีเซล B7",
                         "capacityLitres": 6000, "balanceLitres": 1500, "lowStockLitres": 500, "isLow": false } } }
```
`GET /fuel/transfer-sources`: `{ "data": [ <FuelDepot as in GET /fuel/depots> ] }`.

`POST /fuel/transfers`:
```json
{ "from_depot_id": "uuid", "meter_before": 12480.0, "meter_after": 12780.0,
  "photo_paths": ["app/<person>/<uuid>.jpg"], "note": "optional", "client_request_id": "uuid" }
```
Rules in order (422 unless noted; malformed body 400 `invalid_request`/`invalid_json`):
- keeper check: the caller must hold an active vehicle (`assigned_employee_id = person`) that backs an active depot, else `403 not_depot_keeper` "คุณไม่ได้ถือรถที่เป็นคลังน้ำมัน". The destination is that depot; never read from the body.
- `meter_after > meter_before` (`meter_not_increasing`); litres = round(after − before, 2), computed server side
- 1–3 photos, each owned by the caller (`photo_required`, `too_many_photos`, `photo_not_found`)
- `from_depot_id ≠` the caller's depot (`same_depot`)
- DB rules: same fuel type (`FUEL_TYPE_MISMATCH` "ชนิดน้ำมันของสองคลังไม่ตรงกัน"), stock and capacity (`FUEL_INSUFFICIENT`, `FUEL_OVER_CAPACITY`), active depots — mapped with the Thai messages from `lib/fuel/errors.ts` (add the three new codes there)
- `transferred_at = now()`, `recorded_via = 'app'`, `created_by_person = person`
- idempotent on `client_request_id` (retry → `200`, same record, nothing moved twice; an id owned by someone else → `422 duplicate_request`)

`FuelTransferRecord` (response of POST and items of GET):
```json
{ "id": "uuid", "transferredAt": "ISO", "fromDepotId": "uuid", "fromDepotName": "คลังแม่จัน",
  "toDepotId": "uuid", "toDepotName": "ถังบรรทุก กข 1234", "fuelTypeName": "ดีเซล B7",
  "litres": 300, "meterBefore": 12480, "meterAfter": 12780, "photoUrls": ["<signed>"], "note": null }
```
`GET /fuel/transfers?month=`: `{ "data": { "month": "2026-09", "summary": { "totalLitres": 600, "count": 2 }, "items": [ ... ] } }`.

Code layout: `lib/fuel/app-transfers.ts` (`getKeeperContext`, `listTransferSources`, `createAppTransfer`, `listAppTransfers`), routes under `app/api/employee-app/fuel/{vehicle-depot,transfer-sources,transfers}/route.ts`, reuse `lib/fuel/app-route.ts`, `app-errors.ts`, `app-photos.ts`, `app-summary.ts` patterns. Back-office service: `lib/fuel/transfers.ts` (`saveTransfer`, `deleteTransfer`, `getTransfer`, gated by `fuel_stock` create/update/delete/read) and `lib/fuel/depots.ts` gains `vehicleId` / `vehicleLabel` on `FuelDepot` and `SaveDepotInput`.

## Back-office UI

- Depot form (settings): optional "รถที่ผูกกับคลัง" select (active vehicles not linked elsewhere, plus the currently linked one); the settings table and the overview card show the linked plate.
- Ledger: transfer rows with a badge ("ย้ายเข้า"/"ย้ายออก"), counterparty depot, meters and photo links (`?n=1..3`, attachment route gains `kind=transfer`), "แอป" badge, edit/delete for `fuel_stock` update/delete.
- "ย้ายน้ำมัน" button and modal next to รับ/จ่าย (shown with `fuel_stock:create`): from depot, to depot (filtered to the same fuel type after the first choice), date/time, litres (or meters), photo, note; rejection messages inline; input kept on error (use `submitKeepingInput`).
- Monthly report: extra columns "ย้ายเข้า (ลิตร)" / "ย้ายออก (ลิตร)"; CSV includes them and the ledger CSV includes transfer rows.
- Audit page: table label "ย้ายน้ำมัน" (`fuel_transfers`).

## App (vConnect)

- `data/remote/ApiModels.kt` / `EmpHrApi.kt`: `fuelVehicleDepot()` (nullable data), `fuelTransferSources()`, `createFuelTransfer(FuelTransferRequest)`, `fuelTransfers(month)`; models `FuelVehicleDepot(vehicle, depot)`, `FuelTransferRecord`, `FuelTransferHistory`, `FuelTransferSummary`. The client must treat `"data": null` as "no keeper" (do not treat it as an error).
- Menu: a Home menu item "ย้ายน้ำมัน" (icon `Ic.truck`) that is shown **only** when `fuelVehicleDepot()` returned a depot; hidden while loading, on error, or for non-keepers. The result is loaded once with the other Home data (extend `HomeViewModel`; no extra call per screen). Phone Home and Tablet Home both use the same menu builder.
- `feature/FuelTransferScreen.kt` (+ `Route.FuelTransfer` in `navigation/VConnectApp.kt`): top card "คลังปลายทาง" = the truck depot (name, fuel type, balance / capacity, remaining space), then "เลือกคลังต้นทาง" radio list from `fuelTransferSources()` (name, remaining L; red when `isLow`; a source with less than 1 L is disabled), meter before/after with the computed litres card, 1–3 evidence photos (camera capture + `PhotoCompressor`, upload through `uploadFuelPhoto` first), bottom bar with the litres and "บันทึกการย้าย". Nothing chosen by default. Save is disabled until a source is chosen, the meters are valid (`FuelRules`-style: after > before, ≤ source remaining, ≤ destination free space), and at least one photo exists. One `client_request_id` per attempt, kept for retries; the server's Thai error message is shown and the input is kept. History tab from `fuelTransfers()`. No prices.
- Tests: pure rules (`TransferRules` or `FuelRules` extension) in `RulesTest`; MockWebServer tests for the four calls including `"data": null`; a menu-visibility test (`homeMenu` includes the transfer item only for a keeper).
- Verify with `./gradlew testDebugUnitTest --offline` and `./gradlew assembleDebug --offline`.

## Out of scope

Approval flows, transferring out of the truck depot from the app, sending fuel to a specific person, QR scanning, prices/costs, notifications, deleting or editing a transfer from the app.
