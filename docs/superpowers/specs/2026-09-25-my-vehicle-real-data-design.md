# My Vehicle: real data in the V-Connect app, admin-managed vehicle catalog

Date: 2026-09-25
Repos: `emp-hr` (backend + admin), `vconnect` Android app (`~/Desktop/Claude_Design/vconnect`, not a git repo)

## Goal

The app's "รถของฉัน" screen (`VehicleScreen.kt`) shows sample data almost everywhere. Make it show only real
data. Brand, model and vehicle type become admin-managed catalogs instead of free text / a fixed enum.
Anything with no real data source is removed from the screen, not faked.

## Decisions

- **Show only real data** (no sample numbers, no "sample" badge on this screen).
- **Catalog tables** (`vehicle_types`, `vehicle_brands`, `vehicle_models`), not a single mixed table and not
  free-text autocomplete. Models belong to a brand.
- Vehicle type becomes an admin-managed list (not the fixed 4-value enum).
- One aggregate endpoint for the app: `GET /api/employee-app/vehicle/mine`.

## Part 1: Backend (emp-hr)

- New migration:
  - `vehicle_types(id, name, is_active, created_at, updated_at)`, `vehicle_brands(...)` same shape,
    `vehicle_models(id, brand_id -> vehicle_brands, name, is_active, ...)`.
  - Names unique case-insensitively (models unique per brand). `is_active` soft-disable; no hard delete of a
    row still referenced.
  - `vehicles` gains nullable `type_id`, `brand_id`, `model_id` (FKs, `on delete restrict`).
  - Backfill: create catalog rows from distinct existing `vehicles.brand` / `model` / `vehicle_type` values
    (type enum values mapped to Thai names from `VEHICLE_TYPE_LABELS`) and set the ids on every vehicle.
  - Old `brand`, `model` text columns stay and are kept in sync with the catalogs by DB triggers (other code
    uses them for labels); `vehicle_type` becomes a nullable unused legacy column (check constraint dropped).
    Dropping the legacy columns is a follow-up.
  - RLS on the new tables mirrors `vehicles` (owner or `vehicles` grants: read/create/update/delete), plus the
    `is_active_and_password_ready` restrictive guard.
- `lib/vehicle-catalog.ts`: list/create/update/deactivate for the three catalogs, gated by the existing
  `vehicles` permission resource (same two-layer `requireCan` + RLS pattern as `lib/vehicles.ts`). There is
  no hard delete: entries are deactivated (allowed even when vehicles use them; existing vehicles keep the
  reference, pickers hide inactive entries). Duplicate names -> Thai error.
- `lib/vehicles.ts`: create/update take `typeId`, `brandId`, `modelId` (model must belong to brand);
  reads return the catalog names.
- Admin UI: `/admin/vehicles/catalog` with three sections (ประเภท / ยี่ห้อ / รุ่น): add, rename, activate/deactivate.
  Server actions are thin wrappers, as in `app/admin/vehicles/actions.ts`. The vehicle create/edit forms use
  dropdowns; the model dropdown is filtered by the chosen brand.
- Tests (`tests/unit/`): duplicate names, model-brand consistency, inactive entries hidden from pickers,
  backfill mapping.

## Part 2: Endpoint `GET /api/employee-app/vehicle/mine`

Auth via `requireEmployeeApp`; errors via the same handler style as the other vehicle routes; envelope
`{ "data": ... }`.

```json
{
  "data": {
    "id": "uuid",
    "licensePlate": "1กข 1234",
    "brand": "Isuzu",
    "model": "D-Max",
    "type": "กระบะ",   // null when the vehicle has no catalog type
    "assignedTo": "นาย ทดสอบ วีคอนเนค",
    "taxExpiryDate": "2026-11-02",
    "insuranceExpiryDate": "2027-01-14",
    "lastOdometer": 48210,
    "lastOdometerAt": "2026-09-20T03:12:00Z",
    "repairs": {
      "yearCount": 6,
      "yearCost": 12300,
      "recent": [
        { "id": "uuid", "requestNo": 214, "itemName": "...", "description": "...",
          "repairDate": "2026-09-08", "status": "done", "cost": 450 }
      ]
    }
  }
}
```

- No assigned active vehicle -> `{ "data": null }` (distinct from a load error).
- Vehicle: `vehicles` where `assigned_employee_id = personId and is_active`, joined to the catalogs.
- Odometer: reuse `latestOdometer` from `lib/fuel/app-issues.ts` (export it; do not duplicate).
- Repairs: `repair_requests` for that `vehicle_id`. `yearCount` / `yearCost` count `status = 'approved'` (repairs are approval
  requests: pending/approved/rejected/cancelled) dated in the current calendar year (Bangkok time). `recent` = latest 20 of any status. `cost` may be null.
- `assignedTo`: the person's name from `people`.
- `home` is not changed.
- Tests: no vehicle, previous-year repairs excluded, no odometer, retired vehicle not returned.

### Deliberately dropped (no real data source)

Car photo, per-vehicle fuel type, asset code, registration-book document, "next service" card, "days in
repair", odometer at repair time. Add columns and extend the endpoint later if wanted.

## Part 3: Android app

- `ApiModels.kt`: `MyVehicle`, `VehicleRepairs`, `VehicleRepairItem` (`@Serializable`, nullable defaults like the
  other models).
- `EmpHrApi.kt`: `suspend fun myVehicle(): MyVehicle?` calling `vehicle/mine`; handle `data: null`.
- `VehicleViewModel(api)` with `vehicle: Load<MyVehicle?>` and `refresh(): Job` via the existing `load(...)`.
- `VehicleScreen`: remove the hard-coded `maintenance` list, `Sample.*` usage and `sample = true`; wrap in
  `LoadContent` (loader / `ErrorCard` retry / content); pull-to-refresh reloads it. The fuel-month card keeps
  using `home.fuel` (already real).
  - `Ok(null)`: empty card "ยังไม่มีรถที่ผูกกับคุณ"; the repair/fuel action buttons stay available.
  - "ข้อมูลรถ" tab: plate header (no "[รูปรถ]" placeholder, no status pill), specs (brand/model, type,
    latest odometer or "—", responsible person), documents (tax, insurance/พ.ร.บ.) with three states
    (ok / due within 30 days / expired; "ไม่ได้ระบุ" when no date), fuel card and action buttons.
    "เช็คระยะครั้งถัดไป" card removed.
  - "ประวัติซ่อมบำรุง" tab: two stat tiles (yearly count, yearly cost) and the `recent` list with status pill;
    empty text when none.
- Document-status rule (30 days, matching `lib/vehicle-expiry.ts`) lives in `domain/` with unit tests.
- Tests: `EmpHrApiTest` parsing (has vehicle, `data: null`, null odometer); document-status rule cases.

## Build order

1. emp-hr: migration, catalog lib, admin catalog UI, vehicle forms.
2. emp-hr: `vehicle/mine` endpoint + tests.
3. Android: models, API, ViewModel + tests.
4. Android: screen rewrite; verify in the emulator with test account `0899990001` (assign it a vehicle in
   admin first) for both the has-vehicle and no-vehicle cases.

## Notes / risks

- The test account currently has no assigned vehicle; verification needs one assigned via `/admin/vehicles`.
- The migration runs against the hosted Supabase DB (per `.env.local`); apply deliberately and back up first.
- Old `brand`/`model`/`vehicle_type` columns remain until backfill is verified.

## Amendments (2026-09-25, from reading the code while planning)

- Repair status vocabulary is `pending|approved|rejected|cancelled`; year stats use `approved`.
- Endpoint `type` may be null. Catalog UI is three sections, not tabs.
- Implementation plan: `docs/superpowers/plans/2026-09-25-my-vehicle-real-data.md`.
