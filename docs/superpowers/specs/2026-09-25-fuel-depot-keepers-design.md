# Fuel depot keepers: employees who manage a depot from the app

Date: 2026-09-25
Builds on: `2026-09-25-fuel-transfers-design.md` (transfers, vehicle-linked depots), `2026-09-24-fuel-employee-app-api-design.md`.
Changes one earlier decision: who may use the app's depot menu. ADR-0013 records it (supersedes the vehicle link of ADR-0012; transfers themselves stay).
Apps: emp-hr (this repo) and vConnect (Android, `/Users/mckazine/Desktop/Claude_Design/vconnect`, not a git repo).

## Decisions (confirmed by the user)

1. **Keepers replace the vehicle link.** An admin assigns **employees** to a depot ("ผู้ดูแลคลัง") on the depot form. The depot's link to a vehicle is removed. Existing links are migrated: the vehicle's current assignee becomes a keeper.
2. **Many keepers per depot, and an employee may keep several depots.** The admin decides who. An employee sees the app menu **only** when at least one active depot lists them as a keeper.
3. **What a keeper may do in the app, for the depots they keep:**
   - **Receive** fuel from a supplier into the depot (litres, **price per litre**, supplier name, document number, 1–3 photos of the delivery document, note). Prices are entered here like in the back office; fuel *issues* in the app still show no price.
   - **Transfer** fuel from any other active depot of the **same fuel type** into the depot they keep.
   - Not: transfer out of the depot, edit or delete records, act on depots they do not keep. Fuel issues (fuelling a vehicle) stay open to every employee, unchanged.
4. Records are final when recorded; edit/delete stays back-office only, audited.

## Database (migration `20260925180000_fuel_depot_keepers.sql`)

- `fuel_depots.keeper_person_ids uuid[] not null default '{}'` with a GIN index. An array (not a join table) so the change is captured by the existing depot audit trigger and stays atomic with the depot save. People are never hard-deleted, so no FK is needed; `fuel_save_depot` validates every id (exists, not anonymized) → new error `FUEL_KEEPER_INVALID`.
- Backfill: `keeper_person_ids = array[vehicle.assigned_employee_id]` for each depot with a linked vehicle whose assignee is not null. Then drop `fuel_depots.vehicle_id` and its unique index.
- `fuel_save_depot`: drop the `p_vehicle_id` signature; new optional `p_keeper_ids uuid[] default null` (null = leave keepers unchanged, empty array = clear, otherwise replace; ids de-duplicated). Keep every other argument and behaviour, keep grants (service role only).
- `prevent_vehicle_retire_with_assignment`: back to the original rule only (the "vehicle backs an active depot" clause goes away).
- `fuel_receipts` gains: `extra_attachment_paths text[] not null default '{}'` (check cardinality ≤ 2; the first document stays in `attachment_path`), `recorded_via text not null default 'admin' check in ('admin','app')`, `created_by_person uuid references people(id) on delete set null`, `client_request_id uuid` (unique partial index).
- `fuel_save_receipt`: recreate with new optional args `p_extra_attachment_paths text[] default '{}'`, `p_via text default 'admin'`, `p_person_actor uuid default null`, `p_client_request_id uuid default null` (drop the old signature; old callers keep working through the defaults; re-apply revoke/grant). Behaviour: call `fuel_set_actor(p_actor, p_person_actor)`; idempotent on `client_request_id` (return the existing id, including the `unique_violation` backstop, exactly like `fuel_save_issue`/`fuel_save_transfer`); on an admin edit of an app receipt keep `extra_attachment_paths`, `recorded_via`, `created_by_person`, `client_request_id`.
- `fuel_ledger`: receipt rows return the real `recorded_via`, `file_count = attachment + extras`, and the recorder = the person + " (แอป)" for app receipts (as for issues and transfers). No other column changes.
- `fuel_monthly_summary`, balances, issues, transfers: unchanged.

## Server API (Employee App, `app/api/employee-app/fuel/*`)

Same conventions as the other fuel routes (`requireEmployeeApp`, `{ data }` / `{ error: { code, message } }`, camelCase out, snake_case in, Thai messages). The route **`GET /fuel/vehicle-depot` is removed**; the four routes below replace and extend the transfer routes.

| Method + path | Purpose |
|---|---|
| `GET /fuel/my-depots` | The active depots the caller keeps (empty array when none; this decides menu visibility). |
| `GET /fuel/transfer-sources?depot_id=` | Depots the caller may take fuel from for that destination: active, same fuel type, excluding it. `403 not_depot_keeper` if the caller does not keep `depot_id`. |
| `POST /fuel/transfers` | Transfer into a depot the caller keeps. `to_depot_id` is now **required** in the body and must be one the caller keeps (`403 not_depot_keeper` otherwise). Everything else as in the transfers spec. |
| `GET /fuel/transfers?month=` | Transfers the caller recorded (unchanged). |
| `POST /fuel/depot-receipts` | Receive fuel from a supplier into a kept depot. |
| `GET /fuel/depot-receipts?month=` | Receipts the caller recorded, with a month summary. |

`GET /fuel/my-depots`: `{ "data": [ <FuelDepot as in GET /fuel/depots> ] }`, sorted by name.

`POST /fuel/depot-receipts`:
```json
{ "depot_id": "uuid", "litres": 3000.0, "unit_price": 31.5, "supplier_name": "ปตท.", "document_no": "INV-123",
  "photo_paths": ["app/<person>/<uuid>.jpg"], "note": "optional", "client_request_id": "uuid" }
```
Rules in order (422 unless noted; malformed body 400 `invalid_request` / `invalid_json`):
- idempotency lookup first (a known `client_request_id` returns the original with `200`; an id owned by someone else → `422 duplicate_request`)
- the caller keeps `depot_id` (`403 not_depot_keeper` "คุณไม่ได้เป็นผู้ดูแลคลังนี้")
- `litres` finite, > 0, ≤ 9,999,999.99, rounded to 2 decimals; `unit_price` finite, ≥ 0, ≤ 99,999.9999, rounded to 4 decimals (`invalid_request`); `supplier_name` ≤ 200 and `document_no` ≤ 100 chars, blank → null; `note` ≤ 500
- 1–3 photos, each owned by the caller (`photo_required`, `too_many_photos`, `photo_not_found`)
- DB rules through `fuel_save_receipt`: depot active, capacity (`FUEL_OVER_CAPACITY`), etc., mapped with the Thai messages from `lib/fuel/errors.ts`
- `received_at = now()`, `recorded_via = 'app'`, `created_by_person = person`; a duplicate `document_no` is allowed (the back office warns, the app does not block)

`FuelReceiptRecord` (POST response and items of GET):
```json
{ "id": "uuid", "receivedAt": "ISO", "depotId": "uuid", "depotName": "คลังแม่จัน", "fuelTypeName": "ดีเซล B7",
  "litres": 3000, "unitPrice": 31.5, "totalAmount": 94500, "supplierName": "ปตท.", "documentNo": "INV-123",
  "photoUrls": ["<signed>"], "note": null }
```
`GET /fuel/depot-receipts?month=YYYY-MM`: `{ "data": { "month": "2026-09", "summary": { "totalLitres": 3000, "totalAmount": 94500, "count": 1 }, "items": [ ... ] } }`, newest first, only the caller's own.

Code layout: `lib/fuel/app-keepers.ts` (`listKeptDepots`, `assertKeeper`), `lib/fuel/app-receipts.ts` (`createAppReceipt`, `listAppReceipts`), update `lib/fuel/app-transfers.ts` (destination from the body, checked against the caller's kept depots; drop `getKeeperContext`), routes `app/api/employee-app/fuel/{my-depots,depot-receipts}/route.ts` and updated `transfer-sources`/`transfers` routes; delete `vehicle-depot`. Reuse `app-route.ts`, `app-errors.ts`, `app-photos.ts`. Back-office services: `lib/fuel/depots.ts` (`FuelDepot.keeperPersonIds`, `keeperNames`; `SaveDepotInput.keeperPersonIds?`; remove `vehicleId`/`vehicleLabel` and `listLinkableVehicles`; add `listKeeperCandidates(supabase)`: probation/active, not anonymized people with id and display name, gated by `fuel_stock:read`), `lib/fuel/receipts.ts` (`FuelReceipt` gains `extraAttachmentPaths`, `recordedVia`), `lib/fuel/attachment-path.ts` (`kind = "receipt"` photos 1–3).

## Back-office UI

- Depot form (settings): replace the vehicle select with a keeper multi-select (checkbox list of employees, search box when long): "ผู้ดูแลคลัง (พนักงานที่เห็นเมนูในแอป)". The settings table shows the keepers' names; the overview card shows them too. Keep `submitKeepingInput` and the key-on-values remount.
- Ledger: receipt rows get the meters-style extras: "แอป" badge, photo links `/admin/fuel/attachment/receipt/<id>?n=1..3`, recorder "ชื่อ (แอป)". The receipt edit dialog shows the recorder source and the extra documents read-only; it must keep app receipts' extra documents when an admin edits (never drops them).
- Remove every vehicle-link piece (select, `listLinkableVehicles`, settings column, overview plate).

## App (vConnect)

- `data/remote/ApiModels.kt` / `EmpHrApi.kt`: replace `fuelVehicleDepot()` with `fuelMyDepots(): List<FuelDepot>`; `fuelTransferSources(depotId)`; `createFuelTransfer` request gains `to_depot_id`; add `createFuelDepotReceipt(FuelDepotReceiptRequest)` and `fuelDepotReceipts(month)` with `FuelReceiptRecord`, `FuelReceiptSummary`, `FuelReceiptHistory` (prices present here). Remove the now-unused vehicle-depot models.
- Menu: replace the "ย้ายน้ำมัน" item with **"จัดการคลังน้ำมัน"** (`Ic.fuel`), shown **only** when `fuelMyDepots()` returned at least one depot (hidden while loading, on error, or with none), loaded once with the other Home data (`HomeViewModel`, no extra call per screen). Sub-label: the number of depots ("2 คลัง") or, for one, its remaining litres. Phone and tablet Home share the menu builder.
- Screens (`feature/`):
  - `FuelDepotsScreen` (`Route.FuelDepots`): the kept depots as cards (name, fuel type, balance / capacity, low-stock red); with exactly one depot go straight to its management screen.
  - `FuelDepotManageScreen(depotId)`: depot summary card and two actions "รับเข้าน้ำมัน" and "ย้ายน้ำมันมาใส่คลังนี้", plus a history list (this month's receipts and transfers the caller recorded for this depot, merged by time, receipts show litres and price).
  - `FuelReceiveScreen(depotId)`: litres, price per litre (shows the computed total), supplier, document number, note, 1–3 document photos (camera capture + `PhotoCompressor`, upload first with `uploadFuelPhoto`), save disabled until litres > 0, price ≥ 0 entered, litres ≤ free space, and one photo exists; one `client_request_id` per attempt, kept on retry; the server's Thai error is shown and the input kept.
  - Adapt the existing `FuelTransferScreen` to take `depotId` (destination fixed and shown on top), sources from `fuelTransferSources(depotId)`; everything else stays.
- Tests: MockWebServer tests for the changed/new calls (`my-depots` empty and non-empty, sources with `depot_id`, transfer body with `to_depot_id`, receipt POST body keys and no computed total, receipts history, a 403 `not_depot_keeper`); pure rules for the receive form (litres/price/free space); a menu-visibility test (item present only with ≥ 1 kept depot).
- Verify with `./gradlew testDebugUnitTest --offline` and `./gradlew assembleDebug --offline`.

## Out of scope

Editing or deleting from the app, transfers out of a kept depot, a depot-wide movement ledger in the app, push notifications, QR scanning, per-keeper permissions inside a depot (all keepers of a depot are equal).

## Amendment (2026-09-25, later): transfer form in the app

Requested by the user for the app's transfer screen:

1. **Order:** the screen shows the **source** depot first ("คลังต้นทาง", the picker) and the **destination** ("คลังปลายทาง", the fixed kept depot) after it.
2. **Litres are typed directly.** The transfer no longer asks for meter before/after. `POST /fuel/transfers` takes `litres` (number, finite, > 0, ≤ 9,999,999.99, rounded to 2 decimals; malformed → 400 `invalid_request`, non-positive → 422 `litres_not_positive`). `meter_before` / `meter_after` become optional: if both are sent they must satisfy `meter_after > meter_before` and `litres = round(meter_after − meter_before, 2)` (else 422 `meter_not_increasing` / `litres_mismatch`); if only one is sent → 400. The app stops sending them. Meters stay in the database for admin/legacy records. Fuel *issues* and *receipts* are unchanged.
3. **Evidence photos:** the photo section is titled "รูปหลักฐาน" (1–3 photos, at least one required), no per-photo meter labels.
