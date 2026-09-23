# Fuel Depot module — rebuild design

Date: 2026-09-24
Status: Approved in brainstorming, pending spec review

## Why

The previous fuel module (immutable ledger, tanker vehicles, second-approver
workflows, External App Fueling API) is discarded entirely. The replacement is
a back-office-only depot system sized to how the business actually works.

## Goals

1. Know every depot's current balance and when it needs refilling.
2. Control fuel issued into company vehicles (who, which vehicle, how much, odometer, evidence).
3. Keep a record of fuel received from suppliers for accounting/tax.

Non-goals: cost valuation of issued fuel, transfers between depots, stock-count
adjustments, approval workflows, any Employee App / External App API, fuelling
vehicles that are not registered in the Vehicles module.

## Domain rules

- Admins create any number of **Fuel Depots**. Each depot holds exactly one
  **Fuel Type** (chosen at creation), has a capacity, a low-stock threshold and
  an opening balance.
- Fuel enters a depot only through a **Fuel Receipt** and leaves only through a
  **Fuel Issue** into a registered vehicle. There are no transfers and no
  stock adjustments; wrong numbers are fixed by editing the record.
- All records (depots, receipts, issues, fuel types) can be edited or deleted.
  Every insert/update/delete is written to an audit log with old and new values.
- Balance = opening balance + Σ receipts − Σ issues. It is never stored; it is
  computed from records.
- After any create, edit or delete, every affected depot must satisfy
  `0 ≤ balance ≤ capacity`; otherwise the operation is rejected. Editing a
  record to move it between depots checks both depots.
- A depot's fuel type cannot change once it has receipts or issues.
- A depot with records cannot be deleted; it is deactivated instead. Inactive
  depots and inactive fuel types do not appear in record-entry modals.
- Fuel can be issued only to active vehicles (`vehicles.is_active = true`). The receiving
  employee defaults to the vehicle's current assignee but can be changed to any employee.
- Litres use two decimals. Unit price is Thai baht to four decimals; receipt
  total is `round(litres × unit_price, 2)`.
- Receipt document number is optional; a duplicate number shows a warning but
  does not block saving. Supplier name is optional free text.

## Data model

```
fuel_types
  id uuid pk, name text unique not null, is_active bool default true,
  created_at, updated_at

fuel_depots
  id uuid pk, name text unique not null,
  fuel_type_id uuid not null → fuel_types (restrict),
  capacity_litres numeric(12,2) not null check > 0,
  low_stock_litres numeric(12,2) not null default 0 check >= 0,
  opening_balance_litres numeric(12,2) not null default 0 check >= 0,
  is_active bool default true,
  created_at, created_by → profiles, updated_at, updated_by → profiles

fuel_receipts
  id uuid pk, depot_id → fuel_depots (restrict),
  received_at timestamptz not null,
  litres numeric(12,2) not null check > 0,
  unit_price numeric(12,4) not null check >= 0,
  total_amount numeric(14,2) generated always as (round(litres * unit_price, 2)) stored,
  supplier_name text null, document_no text null,
  attachment_path text null,          -- storage bucket `fuel-attachments`
  note text null,
  created_at, created_by, updated_at, updated_by
  index (depot_id, received_at), index (document_no)

fuel_issues
  id uuid pk, depot_id → fuel_depots (restrict),
  vehicle_id → vehicles (restrict), employee_id → people (restrict),
  issued_at timestamptz not null,
  litres numeric(12,2) not null check > 0,
  odometer numeric(12,1) null,         -- km or engine hours
  photo_path text null,                -- storage bucket `fuel-attachments`
  note text null,
  created_at, created_by, updated_at, updated_by
  index (depot_id, issued_at), index (vehicle_id, issued_at)

fuel_audit_log
  id bigint identity pk, table_name text, row_id uuid,
  action text check in ('insert','update','delete'),
  old_data jsonb, new_data jsonb,
  changed_by uuid → profiles, changed_at timestamptz default now()
  index (table_name, row_id), index (changed_at)

fuel_depot_balances  (view)
  depot_id, opening_balance_litres, received_litres, issued_litres, balance_litres
```

Audit rows are written by one `after insert/update/delete` trigger attached to
`fuel_types`, `fuel_depots`, `fuel_receipts`, `fuel_issues`; `changed_by` is
`auth.uid()`.

### Write path

All writes to depots, receipts and issues go through `security invoker`
Postgres functions so balance checks and writes happen in one transaction:

- `fuel_save_depot(...)`, `fuel_save_receipt(...)`, `fuel_save_issue(...)` —
  insert when id is null, update otherwise.
- `fuel_delete_receipt(id)`, `fuel_delete_issue(id)`, `fuel_delete_depot(id)`.

Each function locks every affected `fuel_depots` row with `select … for update`
(ordered by id to avoid deadlocks), applies the change, recomputes the balance
of each affected depot and raises if a rule is violated. Error codes raised
(via `raise exception using errcode = 'P0001', message = '<CODE>', detail = <json>`):

| Code | Meaning |
|---|---|
| `FUEL_INSUFFICIENT` | balance would go below zero |
| `FUEL_OVER_CAPACITY` | balance would exceed capacity (also covers shrinking capacity below the balance) |
| `FUEL_DEPOT_INACTIVE` | new record targets an inactive depot |
| `FUEL_VEHICLE_INACTIVE` | vehicle is retired (`is_active = false`) |
| `FUEL_TYPE_LOCKED` | changing fuel type of a depot that has records |
| `FUEL_DEPOT_HAS_RECORDS` | deleting a depot that has records |
| `FUEL_TYPE_INACTIVE` | new/changed depot uses an inactive fuel type |
| `FUEL_TYPE_IN_USE` | deleting a fuel type that depots use |
| `FUEL_NOT_FOUND` | record id does not exist |

`detail` carries the depot name, the balance the change would produce, and the capacity, so the UI
can show e.g. "คลัง A มีน้ำมันไม่พอ ขาดอีก 80.00 ลิตร".

### Security

- RLS on all fuel tables. Reads/writes require the caller's permission grant:
  - `fuel_stock` (C/R/U/D): depots, fuel types, receipts.
  - `fuel_records` (C/R/U/D): issues.
  - Audit log and CSV export use the `read` action of the relevant resource.
- Server actions call `canPerform` first; RLS is the second gate (same two-layer pattern as `lib/permissions.ts`).
- Storage bucket `fuel-attachments` is private (images + PDF, 10 MB). Files are served through short-lived signed URLs.

## Back-office screens (`/admin/fuel`)

| Route | Content |
|---|---|
| `/admin/fuel` | Buttons **+ รับน้ำมัน** / **+ จ่ายน้ำมัน** (modals); a card per active depot: name, fuel type, balance / capacity bar, red "ใกล้หมด" badge when balance ≤ low-stock threshold; 20 most recent receipts+issues |
| `/admin/fuel/depots/[id]` | Summary (opening, received, issued, balance); movement table (date, type, ±litres, running balance, recorded by) with date-range filter; edit/delete per row (delete asks for confirmation); CSV export |
| `/admin/fuel/vehicles` | Pick vehicle + date range; table of issues with litres, odometer, distance since previous issue, km/L (or L/hr); warning when odometer goes backwards |
| `/admin/fuel/reports` | Pick month; per-depot received litres, received baht, issued litres, month-end balance; CSV export |
| `/admin/fuel/settings` | Depot CRUD/deactivate; fuel type CRUD/deactivate |
| `/admin/fuel/audit` | Audit log filtered by table, user, date range; old vs new diff |

**Receipt modal:** depot (dropdown shows name · type · balance · free capacity) → received date/time · litres · unit price → live total · supplier name · document no (duplicate warning) · attachment · note.

**Issue modal:** depot → vehicle → employee pre-filled from assignee (editable) · issued date/time · litres · odometer (shows previous reading for the vehicle) · photo · note.

Edit reuses the same modal pre-filled. Rule violations are shown inside the modal in Thai. Buttons and pages are hidden when the admin lacks the needed permission.

## Code layout

```
lib/fuel/depots.ts     list/get/save/deactivate/delete, balances
lib/fuel/receipts.ts   save/delete/list, duplicate document check
lib/fuel/issues.ts     save/delete/list, per-vehicle history
lib/fuel/consumption.ts pure: distance and km/L between consecutive issues
lib/fuel/reports.ts    monthly summary query + pure CSV builder
lib/fuel/audit.ts      list audit log
lib/fuel/errors.ts     pure: DB error code/detail → Thai message
app/admin/fuel/…       pages above, actions.ts, receipt-modal.tsx, issue-modal.tsx
```

## Removing the old module

1. Copy all old fuel files to the session scratchpad as a backup (they were never committed).
2. Keep `supabase/migrations/20260917132951_fuel_module.sql` (it may already be
   applied on the linked remote project). Add a new migration
   `<timestamp>_rebuild_fuel_module.sql` that drops every old fuel table, view,
   function, trigger and storage bucket policy; converts any `tanker`
   vehicles to `pickup` and restores the vehicle-type check without `tanker`;
   then creates the new schema.
3. Delete `lib/fuel*.ts`, `app/api/fuel-receipts`, `app/api/fuel-stock-adjustments`,
   `app/api/fuel-stock-points`, `app/api/fueling-corrections`, `app/api/fuelings`,
   the old `app/admin/fuel/*`, `docs/fuel-module-plan.md`, ADR-0006, ADR-0007, ADR-0008.
4. Remove tanker handling from `lib/vehicles.ts` and vehicle UI; remove Fueling
   / External App Identity Token terms from `CONTEXT.md` and add Fuel Type,
   Fuel Depot, Fuel Receipt, Fuel Issue. Update permission labels for
   `fuel_stock` / `fuel_records`.
5. Write a new ADR: "Fuel depot balance is derived from editable records with an audit log".

## Testing

TDD against local Supabase.

Integration (`tests/integration/fuel-*.test.ts`):
- issue more than balance → `FUEL_INSUFFICIENT`; receipt beyond capacity → `FUEL_OVER_CAPACITY`
- editing a record to move it to another depot checks both depots
- deleting a receipt that would make balance negative is rejected
- two concurrent issues against the same depot cannot overdraw it
- depot fuel type locked once it has records; depot with records cannot be deleted
- inactive depot / vehicle rejected for new records
- every insert/update/delete produces an audit row with correct old/new data
- permission and RLS: admin without grant cannot read or write

Unit (`tests/unit/fuel-*.test.ts`):
- consumption: distance and km/L, first issue, backwards odometer, missing odometer
- CSV builder escaping and number formatting
- error mapping for every code
