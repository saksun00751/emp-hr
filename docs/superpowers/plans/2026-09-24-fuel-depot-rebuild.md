# Fuel Depot Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the old fuel module (ledger, tankers, approvals, External App API) with a back-office fuel depot system: admin-created depots with one fuel type each, supplier receipts in, vehicle issues out, editable records with an audit log, and reports.

**Architecture:** Postgres owns every stock rule. Each write goes through a transactional `fuel_*` function that locks the affected depot rows and rejects any result outside `0 ≤ balance ≤ capacity`. Balance is never stored: it is derived from opening balance + receipts − issues. The TypeScript layer (`lib/fuel/*`) checks permissions with `requirePermission`, reads through the caller's client (RLS is the second gate), and writes by calling the functions through the service-role client with the caller's profile id as `p_actor`. An audit trigger reads that actor.

**Tech Stack:** Next.js 16 App Router (server components + server actions), Supabase Postgres/Storage, `@supabase/supabase-js`, Vitest (unit + integration against local Supabase), Tailwind + shadcn/base-ui components in `components/ui`.

**Spec:** `docs/superpowers/specs/2026-09-24-fuel-depot-rebuild-design.md`

---

## Ground rules for the executor

1. **Read `AGENTS.md` first.** This is Next.js 16. Before writing a page, route handler or server action, skim the matching guide in `node_modules/next/dist/docs/01-app/01-getting-started/` (`03-layouts-and-pages.md`, `07-mutating-data.md`, `15-route-handlers.md`). `params` and `searchParams` are Promises.
2. **The working tree was dirty before this plan started.** Never run `git add -A`, `git add .` or `git commit -a`. Stage only the paths listed in each commit step. These files had unrelated uncommitted changes before this plan. Edit them, but **never stage them**:
   `CONTEXT.md`, `app/admin/layout.tsx`, `lib/vehicles.ts`, `lib/permissions.ts`, `docs/adr/0005-*.md`.
   Report their fuel-related edits to the user at the end so the user can commit them with the rest of their work.
3. Tests only run against **local** Supabase (`tests/setup-env.ts` blocks hosted URLs). Before any integration test, run `npx supabase status`. If it is not running, run `npx supabase start`.
4. **Never push the migration to the linked remote project** (`supabase db push`). That is the user's call.
5. UI text is Thai. Code, comments and docs are English, matching the repo.

## File map

**Deleted**
- `lib/fuel.ts`, `lib/fuel-admin.ts`, `lib/fuel-api-auth.ts`, `lib/fuel-evidence.ts`
- `app/api/fuelings/`, `app/api/fuel-receipts/`, `app/api/fuel-stock-points/`, `app/api/fuel-stock-adjustments/`, `app/api/fueling-corrections/`
- `app/admin/fuel/actions.ts`, `app/admin/fuel/page.tsx` (then recreated with new content)
- `docs/fuel-module-plan.md`, `docs/adr/0006-*.md`, `docs/adr/0007-*.md`, `docs/adr/0008-*.md`

**Created**
| Path | Responsibility |
|---|---|
| `supabase/migrations/20260925090000_rebuild_fuel_module.sql` | Tear down old module; new tables, view, functions, RLS, audit trigger |
| `lib/fuel/errors.ts` | `FuelError`, maps DB error → Thai message (pure) |
| `lib/fuel/consumption.ts` | Distance / km-per-litre between consecutive issues (pure) |
| `lib/fuel/csv.ts` | CSV builder with BOM for Excel (pure) |
| `lib/fuel/dates.ts` | Bangkok day/month ranges → ISO bounds (pure) |
| `lib/fuel/audit-diff.ts` | Field-level diff of audit rows (pure) |
| `lib/fuel/access.ts` | Permission gates + RPC caller |
| `lib/fuel/fuel-types.ts` | Fuel type list/save/delete |
| `lib/fuel/depots.ts` | Depot list/get/save/delete/activate, balances, ledger |
| `lib/fuel/receipts.ts` | Receipt get/save/delete, duplicate document lookup |
| `lib/fuel/issues.ts` | Issue get/save/delete, form options, last odometer, vehicle history |
| `lib/fuel/reports.ts` | Monthly summary |
| `lib/fuel/audit.ts` | Audit log listing |
| `lib/fuel/attachments.ts` | Storage upload + signed URL |
| `app/admin/fuel/actions.ts` | Server actions (thin wrappers) |
| `app/admin/fuel/form-options.ts` | Loads depots/vehicles/employees for modals |
| `app/admin/fuel/fuel-nav.tsx` | Sub-navigation tabs |
| `app/admin/fuel/format.ts` | Number/date formatting helpers for pages |
| `app/admin/fuel/form-options-context.tsx` | Client context carrying modal options |
| `app/admin/fuel/receipt-dialog.tsx` | Receipt create/edit modal |
| `app/admin/fuel/issue-dialog.tsx` | Issue create/edit modal |
| `app/admin/fuel/record-buttons.tsx` | New/edit/delete buttons |
| `app/admin/fuel/page-context.tsx` | Per-page caller/permission loader + no-access view |
| `app/admin/fuel/ledger-table.tsx` | Shared receipts/issues table |
| `app/admin/fuel/page.tsx` | Overview |
| `app/admin/fuel/depots/[id]/page.tsx` | Depot detail + ledger |
| `app/admin/fuel/vehicles/page.tsx` | Per-vehicle history |
| `app/admin/fuel/reports/page.tsx` | Monthly summary |
| `app/admin/fuel/settings/page.tsx` + `depot-dialog.tsx` + `fuel-type-row.tsx` | Depot + fuel type management |
| `app/admin/fuel/audit/page.tsx` | Audit log |
| `app/admin/fuel/export/route.ts` | CSV downloads |
| `app/admin/fuel/attachment/[kind]/[id]/route.ts` | Redirect to signed file URL |
| `docs/adr/0010-fuel-depot-balance-derived-from-editable-records.md` | New ADR |
| `tests/unit/fuel-*.test.ts`, `tests/integration/fuel-helpers.ts`, `tests/integration/fuel-*.test.ts` | Tests |

**Modified:** `lib/vehicles.ts`, `lib/supabase/env.ts`, `.env.local.example`, `app/admin/permissions/permission-labels.ts`, `CONTEXT.md`, `docs/adr/0009-*.md`, stale comments in `lib/leave.ts`, `lib/payslip-storage.ts`, `lib/employee-app-auth.ts`, `lib/employee-auth.ts`, `tests/integration/employee-app-routes.test.ts`.

---

### Task 1: Back up and remove the old module

**Files:** listed under "Deleted" above, plus `lib/vehicles.ts`, `lib/supabase/env.ts`, `.env.local.example`, and the comment-only edits.

- [ ] **Step 1: Back up the old files.** None of them were ever committed.

```bash
BACKUP="$TMPDIR/fuel-old-backup-$(date +%Y%m%d%H%M%S)"
mkdir -p "$BACKUP"
cd /Users/mckazine/Desktop/emp-hr
tar czf "$BACKUP/fuel-old.tgz" lib/fuel.ts lib/fuel-admin.ts lib/fuel-api-auth.ts lib/fuel-evidence.ts \
  app/api/fuelings app/api/fuel-receipts app/api/fuel-stock-points app/api/fuel-stock-adjustments app/api/fueling-corrections \
  app/admin/fuel docs/fuel-module-plan.md docs/adr/0006-*.md docs/adr/0007-*.md docs/adr/0008-*.md
tar tzf "$BACKUP/fuel-old.tgz" | wc -l
echo "$BACKUP"
```
Expected: a file count > 15. Record the printed backup path for the final report. If the session has a scratchpad directory, use it instead of `$TMPDIR`.

- [ ] **Step 2: Delete the old files.**

```bash
cd /Users/mckazine/Desktop/emp-hr
rm -f lib/fuel.ts lib/fuel-admin.ts lib/fuel-api-auth.ts lib/fuel-evidence.ts
rm -rf app/api/fuelings app/api/fuel-receipts app/api/fuel-stock-points app/api/fuel-stock-adjustments app/api/fueling-corrections
rm -rf app/admin/fuel
rm -f docs/fuel-module-plan.md docs/adr/0006-*.md docs/adr/0007-*.md docs/adr/0008-*.md
```

- [ ] **Step 3: Remove the External App fuel env helpers.** In `lib/supabase/env.ts`, delete the three functions `getFuelExternalAppPublicKey`, `getFuelExternalAppIssuer` and `getFuelExternalAppAudience`. Then replace the docstring above `getEmployeeAppJwtSecret` with:

```ts
/**
 * Server-only. This system both signs and verifies Employee App Access
 * Tokens (ADR-0009), so a single shared HS256 secret is enough — never send
 * this to a client or to the Employee App.
 */
```

In `.env.local.example`, delete these lines:

```
# Fuel API: public key and claims used to verify External App identity JWTs.
# Store PEM newlines as literal `\\n` when using a single-line environment value.
FUEL_EXTERNAL_APP_PUBLIC_KEY=replace-with-external-app-rs256-public-key
FUEL_EXTERNAL_APP_ISSUER=https://external-app.example.com
FUEL_EXTERNAL_APP_AUDIENCE=emp-hr-fuel-api

```
Then change `# Employee App Access Tokens (ADR-0009) — unlike the Fuel API above, there is` to `# Employee App Access Tokens (ADR-0009) — there is`.

- [ ] **Step 4: Remove the tanker vehicle type.** In `lib/vehicles.ts` (edit only, never stage):

```ts
export const VEHICLE_TYPES = ["sedan", "pickup", "van", "motorcycle"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  sedan: "รถเก๋ง",
  pickup: "กระบะ",
  van: "ตู้",
  motorcycle: "มอเตอร์ไซค์",
};
```

- [ ] **Step 5: Fix stale comments that point at deleted files.**
  - `lib/employee-app-auth.ts` top docstring: replace the sentence starting `Distinct from \`lib/fuel-api-auth.ts\`'s ...` through `... (ADR-0004).` with: `This system both signs and verifies Employee App Access Tokens itself (HS256, a single shared secret) — the Employee App Credential's bcrypt hash never leaves this system (ADR-0004).` In `requireEmployeeApp`'s docstring, change `(attendance, leave, payslips, profile — everything except Fueling)` to `(attendance, leave, payslips, profile)`.
  - `lib/employee-auth.ts`: change `Same \`.code\` shape as \`EmployeeAppAuthError\`/\`FuelApiAuthError\`. Message` to `Same \`.code\` shape as \`EmployeeAppAuthError\`. Message`, and `same as those two` to `same as that one`.
  - `lib/leave.ts`: change `(same "business rule lives in a transactional function" shape\n * as \`post_fueling\`, ADR-0007)` to `(business rule lives in a transactional function)`.
  - `lib/payslip-storage.ts`: change the first comment to `/** Same shape as lib/leave-attachments.ts's uploadLeaveAttachment. */`.
  - `lib/leave-attachments.ts`: change its first comment to `/** Accepts images and PDFs up to 10 MB. */`.
  - `tests/integration/employee-app-routes.test.ts`: change `no prior\n * art existed for app/api/ or lib/fuel-api-auth.ts)` to `no prior\n * art existed for app/api/)`.

- [ ] **Step 6: Verify nothing still imports the old code.**

```bash
cd /Users/mckazine/Desktop/emp-hr
grep -rnE "lib/fuel(-admin|-api-auth|-evidence)?\"|from \"@/lib/fuel\"|getFuelExternalApp|'tanker'|\"tanker\"" app lib tests components scripts || echo CLEAN
npx tsc --noEmit
```
Expected: `CLEAN`, and `tsc` exits 0. The admin nav still links to `/admin/fuel`, which 404s until Task 12. That is expected.

- [ ] **Step 7: Commit.** Deleted files were untracked, so only the clean tracked files are staged:

```bash
git add lib/supabase/env.ts .env.local.example lib/employee-app-auth.ts lib/employee-auth.ts lib/leave.ts lib/payslip-storage.ts lib/leave-attachments.ts tests/integration/employee-app-routes.test.ts
git commit -m "chore: remove old fuel module references

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
If `git status` shows any of those files was already modified before this plan, leave it unstaged and note it.

---

### Task 2: Migration — tear down old schema, create new schema

**Files:**
- Create: `supabase/migrations/20260925090000_rebuild_fuel_module.sql`

- [ ] **Step 1: Write the migration.**

```sql
-- Rebuild of the fuel module (docs/superpowers/specs/2026-09-24-fuel-depot-rebuild-design.md, ADR-0010).
--
-- 20260917132951_fuel_module.sql stays in history because it may already be
-- applied to the linked project. This migration drops everything it created
-- except the `fuel_stock` / `fuel_records` permission resources and their
-- preset grants, which the new module reuses. The old `fuel-evidence`
-- bucket is left in place: Supabase blocks deleting storage rows from SQL,
-- and nothing references the bucket any more.

-- ---------------------------------------------------------------------------
-- 1. Tear down the old module
-- ---------------------------------------------------------------------------
drop trigger if exists vehicles_create_tanker_stock_point on public.vehicles;
drop trigger if exists vehicles_prevent_invalid_retirement on public.vehicles;
drop function if exists public.create_tanker_stock_point();
drop function if exists public.prevent_vehicle_retire_with_assignment_or_fuel();
drop function if exists public.post_fueling(uuid, uuid, uuid, uuid, numeric, text, numeric, numeric);
drop function if exists public.post_fuel_transfer(uuid, uuid, numeric, uuid, uuid);
drop function if exists public.post_fuel_receipt(uuid, text, date, numeric, numeric, text, uuid);
drop function if exists public.propose_fuel_stock_adjustment(uuid, numeric, text, uuid);
drop function if exists public.approve_fuel_stock_adjustment(uuid, uuid);
drop function if exists public.approve_fueling_correction(uuid, uuid);

drop table if exists public.fueling_correction_requests cascade;
drop table if exists public.fuelings cascade;
drop table if exists public.fuel_stock_adjustments cascade;
drop table if exists public.fuel_receipts cascade;
drop table if exists public.fuel_stock_movement_lines cascade;
drop table if exists public.fuel_stock_movements cascade;
drop table if exists public.fuel_stock_points cascade;
drop table if exists public.fuel_suppliers cascade;

update public.vehicles set vehicle_type = 'pickup', updated_at = now() where vehicle_type = 'tanker';
alter table public.vehicles drop constraint if exists vehicles_vehicle_type_check;
alter table public.vehicles add constraint vehicles_vehicle_type_check
  check (vehicle_type in ('sedan', 'pickup', 'van', 'motorcycle'));

-- The old trigger also enforced "unassign before retire"; keep that rule.
create or replace function public.prevent_vehicle_retire_with_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.is_active and not new.is_active and new.assigned_employee_id is not null then
    raise exception 'vehicle must be unassigned before retirement';
  end if;
  return new;
end;
$$;

create trigger vehicles_prevent_invalid_retirement
before update of is_active, assigned_employee_id on public.vehicles
for each row execute function public.prevent_vehicle_retire_with_assignment();

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table public.fuel_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index fuel_types_name_key on public.fuel_types (lower(btrim(name)));

create table public.fuel_depots (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  fuel_type_id uuid not null references public.fuel_types(id) on delete restrict,
  capacity_litres numeric(12,2) not null check (capacity_litres > 0),
  low_stock_litres numeric(12,2) not null default 0 check (low_stock_litres >= 0),
  opening_balance_litres numeric(12,2) not null default 0 check (opening_balance_litres >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create unique index fuel_depots_name_key on public.fuel_depots (lower(btrim(name)));
create index fuel_depots_fuel_type_idx on public.fuel_depots (fuel_type_id);

create table public.fuel_receipts (
  id uuid primary key default gen_random_uuid(),
  depot_id uuid not null references public.fuel_depots(id) on delete restrict,
  received_at timestamptz not null,
  litres numeric(12,2) not null check (litres > 0),
  unit_price numeric(12,4) not null check (unit_price >= 0),
  total_amount numeric(14,2) generated always as (round(litres * unit_price, 2)) stored,
  supplier_name text,
  document_no text,
  attachment_path text,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index fuel_receipts_depot_time_idx on public.fuel_receipts (depot_id, received_at);
create index fuel_receipts_document_no_idx on public.fuel_receipts (lower(document_no)) where document_no is not null;

create table public.fuel_issues (
  id uuid primary key default gen_random_uuid(),
  depot_id uuid not null references public.fuel_depots(id) on delete restrict,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  employee_id uuid not null references public.people(id) on delete restrict,
  issued_at timestamptz not null,
  litres numeric(12,2) not null check (litres > 0),
  odometer numeric(12,1) check (odometer is null or odometer >= 0),
  photo_path text,
  note text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index fuel_issues_depot_time_idx on public.fuel_issues (depot_id, issued_at);
create index fuel_issues_vehicle_time_idx on public.fuel_issues (vehicle_id, issued_at);

create table public.fuel_audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index fuel_audit_log_row_idx on public.fuel_audit_log (table_name, row_id);
create index fuel_audit_log_time_idx on public.fuel_audit_log (changed_at desc);

insert into public.fuel_types (name) values ('ดีเซล');

-- ---------------------------------------------------------------------------
-- 3. Balance view (service role only: it must count every row regardless of
--    the caller's RLS visibility, so lib/fuel gates it in application code)
-- ---------------------------------------------------------------------------
create view public.fuel_depot_balances as
select
  d.id as depot_id,
  d.opening_balance_litres,
  coalesce(r.litres, 0)::numeric(14,2) as received_litres,
  coalesce(i.litres, 0)::numeric(14,2) as issued_litres,
  (d.opening_balance_litres + coalesce(r.litres, 0) - coalesce(i.litres, 0))::numeric(14,2) as balance_litres
from public.fuel_depots d
left join (select depot_id, sum(litres) as litres from public.fuel_receipts group by depot_id) r on r.depot_id = d.id
left join (select depot_id, sum(litres) as litres from public.fuel_issues group by depot_id) i on i.depot_id = d.id;

revoke all on public.fuel_depot_balances from anon, authenticated;
grant select on public.fuel_depot_balances to service_role;

-- ---------------------------------------------------------------------------
-- 4. Audit trigger. The actor is set per transaction by fuel_set_actor(),
--    because writes arrive through the service-role client (auth.uid() is null).
-- ---------------------------------------------------------------------------
create or replace function public.fuel_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := nullif(current_setting('fuel.actor_id', true), '')::uuid;
begin
  if tg_op = 'INSERT' then
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by)
    values (tg_table_name, new.id, 'insert', null, to_jsonb(new), actor);
  elsif tg_op = 'UPDATE' then
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by)
    values (tg_table_name, new.id, 'update', to_jsonb(old), to_jsonb(new), actor);
  else
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by)
    values (tg_table_name, old.id, 'delete', to_jsonb(old), null, actor);
  end if;
  return null;
end;
$$;

create trigger fuel_types_audit after insert or update or delete on public.fuel_types
for each row execute function public.fuel_audit();
create trigger fuel_depots_audit after insert or update or delete on public.fuel_depots
for each row execute function public.fuel_audit();
create trigger fuel_receipts_audit after insert or update or delete on public.fuel_receipts
for each row execute function public.fuel_audit();
create trigger fuel_issues_audit after insert or update or delete on public.fuel_issues
for each row execute function public.fuel_audit();

-- ---------------------------------------------------------------------------
-- 5. Write-path helpers
-- ---------------------------------------------------------------------------
create or replace function public.fuel_set_actor(p_actor uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform set_config('fuel.actor_id', coalesce(p_actor::text, ''), true);
end;
$$;

-- Locks depot rows in id order so two writers never deadlock.
create or replace function public.fuel_lock_depots(p_ids uuid[])
returns void
language plpgsql
set search_path = public
as $$
begin
  perform 1 from fuel_depots where id = any(p_ids) order by id for update;
end;
$$;

-- Raises unless 0 <= balance <= capacity. Called after the change is applied,
-- while the depot row is still locked, so the check sees the committed state
-- of every other writer plus this transaction's own change.
create or replace function public.fuel_assert_depot_in_range(p_depot_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  depot fuel_depots%rowtype;
  balance numeric;
begin
  select * into depot from fuel_depots where id = p_depot_id;
  if not found then
    return;
  end if;
  balance := depot.opening_balance_litres
    + coalesce((select sum(litres) from fuel_receipts where depot_id = p_depot_id), 0)
    - coalesce((select sum(litres) from fuel_issues where depot_id = p_depot_id), 0);
  if balance < 0 then
    raise exception using message = 'FUEL_INSUFFICIENT',
      detail = json_build_object('depot_name', depot.name, 'balance_after', balance, 'capacity', depot.capacity_litres)::text;
  end if;
  if balance > depot.capacity_litres then
    raise exception using message = 'FUEL_OVER_CAPACITY',
      detail = json_build_object('depot_name', depot.name, 'balance_after', balance, 'capacity', depot.capacity_litres)::text;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Fuel types
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_type(p_actor uuid, p_id uuid, p_name text, p_is_active boolean)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  saved_id uuid;
begin
  perform fuel_set_actor(p_actor);
  if p_id is null then
    insert into fuel_types (name, is_active) values (btrim(p_name), p_is_active) returning id into saved_id;
  else
    update fuel_types set name = btrim(p_name), is_active = p_is_active, updated_at = now()
    where id = p_id returning id into saved_id;
    if saved_id is null then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
  end if;
  return saved_id;
end;
$$;

create or replace function public.fuel_delete_type(p_actor uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform fuel_set_actor(p_actor);
  if exists (select 1 from fuel_depots where fuel_type_id = p_id) then
    raise exception using message = 'FUEL_TYPE_IN_USE';
  end if;
  delete from fuel_types where id = p_id;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Depots
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_depot(
  p_actor uuid,
  p_id uuid,
  p_name text,
  p_fuel_type_id uuid,
  p_capacity numeric,
  p_low_stock numeric,
  p_opening numeric,
  p_is_active boolean
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_depots%rowtype;
  saved_id uuid;
begin
  perform fuel_set_actor(p_actor);

  if p_id is not null then
    select * into old_row from fuel_depots where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
  end if;

  if (p_id is null or old_row.fuel_type_id <> p_fuel_type_id)
     and not exists (select 1 from fuel_types where id = p_fuel_type_id and is_active) then
    raise exception using message = 'FUEL_TYPE_INACTIVE';
  end if;

  if p_id is null then
    insert into fuel_depots (name, fuel_type_id, capacity_litres, low_stock_litres, opening_balance_litres, is_active, created_by, updated_by)
    values (btrim(p_name), p_fuel_type_id, p_capacity, p_low_stock, p_opening, p_is_active, p_actor, p_actor)
    returning id into saved_id;
  else
    if old_row.fuel_type_id <> p_fuel_type_id
       and (exists (select 1 from fuel_receipts where depot_id = p_id)
            or exists (select 1 from fuel_issues where depot_id = p_id)) then
      raise exception using message = 'FUEL_TYPE_LOCKED',
        detail = json_build_object('depot_name', old_row.name)::text;
    end if;
    update fuel_depots
    set name = btrim(p_name), fuel_type_id = p_fuel_type_id, capacity_litres = p_capacity,
        low_stock_litres = p_low_stock, opening_balance_litres = p_opening, is_active = p_is_active,
        updated_at = now(), updated_by = p_actor
    where id = p_id
    returning id into saved_id;
  end if;

  perform fuel_assert_depot_in_range(saved_id);
  return saved_id;
end;
$$;

create or replace function public.fuel_delete_depot(p_actor uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_depots%rowtype;
begin
  perform fuel_set_actor(p_actor);
  select * into old_row from fuel_depots where id = p_id for update;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  if exists (select 1 from fuel_receipts where depot_id = p_id)
     or exists (select 1 from fuel_issues where depot_id = p_id) then
    raise exception using message = 'FUEL_DEPOT_HAS_RECORDS',
      detail = json_build_object('depot_name', old_row.name)::text;
  end if;
  delete from fuel_depots where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Receipts
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_receipt(
  p_actor uuid,
  p_id uuid,
  p_depot_id uuid,
  p_received_at timestamptz,
  p_litres numeric,
  p_unit_price numeric,
  p_supplier_name text,
  p_document_no text,
  p_attachment_path text,
  p_note text
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_receipts%rowtype;
  depot fuel_depots%rowtype;
  saved_id uuid;
begin
  perform fuel_set_actor(p_actor);

  if p_id is not null then
    select * into old_row from fuel_receipts where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
    perform fuel_lock_depots(array[old_row.depot_id, p_depot_id]);
  else
    perform fuel_lock_depots(array[p_depot_id]);
  end if;

  select * into depot from fuel_depots where id = p_depot_id;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  if not depot.is_active and (p_id is null or old_row.depot_id <> p_depot_id) then
    raise exception using message = 'FUEL_DEPOT_INACTIVE',
      detail = json_build_object('depot_name', depot.name)::text;
  end if;

  if p_id is null then
    insert into fuel_receipts (depot_id, received_at, litres, unit_price, supplier_name, document_no, attachment_path, note, created_by, updated_by)
    values (p_depot_id, p_received_at, p_litres, p_unit_price, nullif(btrim(p_supplier_name), ''),
            nullif(btrim(p_document_no), ''), p_attachment_path, nullif(btrim(p_note), ''), p_actor, p_actor)
    returning id into saved_id;
  else
    update fuel_receipts
    set depot_id = p_depot_id, received_at = p_received_at, litres = p_litres, unit_price = p_unit_price,
        supplier_name = nullif(btrim(p_supplier_name), ''), document_no = nullif(btrim(p_document_no), ''),
        attachment_path = p_attachment_path, note = nullif(btrim(p_note), ''),
        updated_at = now(), updated_by = p_actor
    where id = p_id
    returning id into saved_id;
    if old_row.depot_id <> p_depot_id then
      perform fuel_assert_depot_in_range(old_row.depot_id);
    end if;
  end if;

  perform fuel_assert_depot_in_range(p_depot_id);
  return saved_id;
end;
$$;

create or replace function public.fuel_delete_receipt(p_actor uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_receipts%rowtype;
begin
  perform fuel_set_actor(p_actor);
  select * into old_row from fuel_receipts where id = p_id for update;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  perform fuel_lock_depots(array[old_row.depot_id]);
  delete from fuel_receipts where id = p_id;
  perform fuel_assert_depot_in_range(old_row.depot_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Issues
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_issue(
  p_actor uuid,
  p_id uuid,
  p_depot_id uuid,
  p_vehicle_id uuid,
  p_employee_id uuid,
  p_issued_at timestamptz,
  p_litres numeric,
  p_odometer numeric,
  p_photo_path text,
  p_note text
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_issues%rowtype;
  depot fuel_depots%rowtype;
  saved_id uuid;
begin
  perform fuel_set_actor(p_actor);

  if p_id is not null then
    select * into old_row from fuel_issues where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
    perform fuel_lock_depots(array[old_row.depot_id, p_depot_id]);
  else
    perform fuel_lock_depots(array[p_depot_id]);
  end if;

  select * into depot from fuel_depots where id = p_depot_id;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  if not depot.is_active and (p_id is null or old_row.depot_id <> p_depot_id) then
    raise exception using message = 'FUEL_DEPOT_INACTIVE',
      detail = json_build_object('depot_name', depot.name)::text;
  end if;
  if (p_id is null or old_row.vehicle_id <> p_vehicle_id)
     and not exists (select 1 from vehicles where id = p_vehicle_id and is_active) then
    raise exception using message = 'FUEL_VEHICLE_INACTIVE';
  end if;

  if p_id is null then
    insert into fuel_issues (depot_id, vehicle_id, employee_id, issued_at, litres, odometer, photo_path, note, created_by, updated_by)
    values (p_depot_id, p_vehicle_id, p_employee_id, p_issued_at, p_litres, p_odometer, p_photo_path,
            nullif(btrim(p_note), ''), p_actor, p_actor)
    returning id into saved_id;
  else
    update fuel_issues
    set depot_id = p_depot_id, vehicle_id = p_vehicle_id, employee_id = p_employee_id, issued_at = p_issued_at,
        litres = p_litres, odometer = p_odometer, photo_path = p_photo_path, note = nullif(btrim(p_note), ''),
        updated_at = now(), updated_by = p_actor
    where id = p_id
    returning id into saved_id;
    if old_row.depot_id <> p_depot_id then
      perform fuel_assert_depot_in_range(old_row.depot_id);
    end if;
  end if;

  perform fuel_assert_depot_in_range(p_depot_id);
  return saved_id;
end;
$$;

create or replace function public.fuel_delete_issue(p_actor uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_issues%rowtype;
begin
  perform fuel_set_actor(p_actor);
  select * into old_row from fuel_issues where id = p_id for update;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  perform fuel_lock_depots(array[old_row.depot_id]);
  delete from fuel_issues where id = p_id;
  perform fuel_assert_depot_in_range(old_row.depot_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Read functions (service role only; lib/fuel gates them)
-- ---------------------------------------------------------------------------
-- Movements with a running balance per depot. The running balance is over
-- all of the depot's history, then filtered to [p_from, p_to).
create or replace function public.fuel_ledger(
  p_depot_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_limit integer
)
returns table (
  kind text,
  id uuid,
  depot_id uuid,
  depot_name text,
  occurred_at timestamptz,
  delta_litres numeric,
  running_balance numeric,
  label text,
  has_file boolean,
  recorded_by text
)
language sql
stable
set search_path = public
as $$
  with movements as (
    select 'receipt'::text as kind, r.id, r.depot_id, r.received_at as occurred_at, r.litres as delta,
           concat_ws(' · ', r.supplier_name, r.document_no) as label,
           r.attachment_path is not null as has_file, r.created_by, r.created_at
    from fuel_receipts r
    where p_depot_id is null or r.depot_id = p_depot_id
    union all
    select 'issue', i.id, i.depot_id, i.issued_at, -i.litres,
           concat_ws(' · ', v.license_plate, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')),
           i.photo_path is not null, i.created_by, i.created_at
    from fuel_issues i
    join vehicles v on v.id = i.vehicle_id
    join people p on p.id = i.employee_id
    where p_depot_id is null or i.depot_id = p_depot_id
  ),
  running as (
    select m.*, d.name as depot_name,
           d.opening_balance_litres + sum(m.delta) over (
             partition by m.depot_id order by m.occurred_at, m.created_at, m.id
             rows between unbounded preceding and current row
           ) as running_balance
    from movements m
    join fuel_depots d on d.id = m.depot_id
  )
  select r.kind, r.id, r.depot_id, r.depot_name, r.occurred_at, r.delta, r.running_balance, r.label, r.has_file,
         coalesce(pr.display_name, pr.username)
  from running r
  left join profiles pr on pr.id = r.created_by
  where r.occurred_at >= p_from and r.occurred_at < p_to
  order by r.occurred_at desc, r.created_at desc, r.id desc
  limit p_limit;
$$;

create or replace function public.fuel_monthly_summary(p_month date)
returns table (
  depot_id uuid,
  depot_name text,
  fuel_type_name text,
  is_active boolean,
  received_litres numeric,
  received_amount numeric,
  issued_litres numeric,
  closing_balance numeric
)
language sql
stable
set search_path = public
as $$
  with bounds as (
    select date_trunc('month', p_month::timestamp) at time zone 'Asia/Bangkok' as start_at,
           (date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Bangkok' as end_at
  )
  select
    d.id, d.name, t.name, d.is_active,
    coalesce((select sum(r.litres) from fuel_receipts r where r.depot_id = d.id and r.received_at >= b.start_at and r.received_at < b.end_at), 0),
    coalesce((select sum(r.total_amount) from fuel_receipts r where r.depot_id = d.id and r.received_at >= b.start_at and r.received_at < b.end_at), 0),
    coalesce((select sum(i.litres) from fuel_issues i where i.depot_id = d.id and i.issued_at >= b.start_at and i.issued_at < b.end_at), 0),
    d.opening_balance_litres
      + coalesce((select sum(r.litres) from fuel_receipts r where r.depot_id = d.id and r.received_at < b.end_at), 0)
      - coalesce((select sum(i.litres) from fuel_issues i where i.depot_id = d.id and i.issued_at < b.end_at), 0)
  from fuel_depots d
  join fuel_types t on t.id = d.fuel_type_id
  cross join bounds b
  order by d.name;
$$;

-- ---------------------------------------------------------------------------
-- 11. Lock down functions: only the service role may call them
-- ---------------------------------------------------------------------------
revoke all on function public.fuel_set_actor(uuid) from public, anon, authenticated;
revoke all on function public.fuel_lock_depots(uuid[]) from public, anon, authenticated;
revoke all on function public.fuel_assert_depot_in_range(uuid) from public, anon, authenticated;
revoke all on function public.fuel_save_type(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.fuel_delete_type(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean) from public, anon, authenticated;
revoke all on function public.fuel_delete_depot(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fuel_save_receipt(uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, text, text) from public, anon, authenticated;
revoke all on function public.fuel_delete_receipt(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fuel_save_issue(uuid, uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, text, text) from public, anon, authenticated;
revoke all on function public.fuel_delete_issue(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.fuel_monthly_summary(date) from public, anon, authenticated;
revoke all on function public.fuel_audit() from public, anon, authenticated;

grant execute on function public.fuel_save_type(uuid, uuid, text, boolean) to service_role;
grant execute on function public.fuel_delete_type(uuid, uuid) to service_role;
grant execute on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean) to service_role;
grant execute on function public.fuel_delete_depot(uuid, uuid) to service_role;
grant execute on function public.fuel_save_receipt(uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, text, text) to service_role;
grant execute on function public.fuel_delete_receipt(uuid, uuid) to service_role;
grant execute on function public.fuel_save_issue(uuid, uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, text, text) to service_role;
grant execute on function public.fuel_delete_issue(uuid, uuid) to service_role;
grant execute on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) to service_role;
grant execute on function public.fuel_monthly_summary(date) to service_role;
grant execute on function public.fuel_set_actor(uuid) to service_role;
grant execute on function public.fuel_lock_depots(uuid[]) to service_role;
grant execute on function public.fuel_assert_depot_in_range(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 12. RLS: reads only. No write policies — writes go through the functions.
-- ---------------------------------------------------------------------------
create or replace function public.has_fuel_grant(p_resource text, p_action text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_owner() or exists (
    select 1 from public.permission_grants
    where admin_id = auth.uid() and resource = p_resource and action = p_action and granted
  );
$$;

alter table public.fuel_types enable row level security;
alter table public.fuel_depots enable row level security;
alter table public.fuel_receipts enable row level security;
alter table public.fuel_issues enable row level security;
alter table public.fuel_audit_log enable row level security;

create policy fuel_types_select on public.fuel_types for select to authenticated
using (public.has_fuel_grant('fuel_stock', 'read') or public.has_fuel_grant('fuel_records', 'read'));
create policy fuel_depots_select on public.fuel_depots for select to authenticated
using (public.has_fuel_grant('fuel_stock', 'read') or public.has_fuel_grant('fuel_records', 'read'));
create policy fuel_receipts_select on public.fuel_receipts for select to authenticated
using (public.has_fuel_grant('fuel_stock', 'read'));
create policy fuel_issues_select on public.fuel_issues for select to authenticated
using (public.has_fuel_grant('fuel_records', 'read'));
create policy fuel_audit_log_select on public.fuel_audit_log for select to authenticated
using (
  case when table_name = 'fuel_issues'
    then public.has_fuel_grant('fuel_records', 'read')
    else public.has_fuel_grant('fuel_stock', 'read')
  end
);

create policy fuel_types_active_account_guard on public.fuel_types as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_depots_active_account_guard on public.fuel_depots as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_receipts_active_account_guard on public.fuel_receipts as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_issues_active_account_guard on public.fuel_issues as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_audit_log_active_account_guard on public.fuel_audit_log as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());

-- ---------------------------------------------------------------------------
-- 13. Storage for receipt documents and issue photos
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fuel-attachments', 'fuel-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
```

- [ ] **Step 2: Apply to local Supabase.**

```bash
cd /Users/mckazine/Desktop/emp-hr
npx supabase status >/dev/null 2>&1 || npx supabase start
npx supabase migration up --local
```
Expected: `Applying migration 20260925090000_rebuild_fuel_module.sql...` with no error. If the local DB is in a strange state, run `npx supabase db reset` instead. It wipes local data only, and it replays every migration from scratch.

- [ ] **Step 3: Smoke-check the schema.**

```bash
npx supabase db query --local "select name from public.fuel_types; select count(*) from public.fuel_depot_balances; select to_regclass('public.fuel_stock_points') as old_table_gone;"
```
If `supabase db query` is unavailable in this CLI version, use: `psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -c "..."`.
Expected: one row `ดีเซล`, count `0`, and `old_table_gone` null.

- [ ] **Step 4: Run the existing vehicle tests.** They confirm the retirement trigger still works.

```bash
npx vitest run tests/integration/vehicles.test.ts
```
Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20260925090000_rebuild_fuel_module.sql
git commit -m "feat(fuel): replace fuel schema with depot/receipt/issue model

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Pure helper — error mapping

**Files:**
- Create: `lib/fuel/errors.ts`
- Test: `tests/unit/fuel-errors.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { FuelError, fuelErrorMessage, toFuelError } from "@/lib/fuel/errors";

const detail = (value: object) => JSON.stringify(value);

describe("fuelErrorMessage", () => {
  it("explains insufficient stock with the shortfall", () => {
    expect(
      fuelErrorMessage({
        message: "FUEL_INSUFFICIENT",
        details: detail({ depot_name: "คลัง A", balance_after: -80, capacity: 1000 }),
      })
    ).toBe('คลัง "คลัง A" มีน้ำมันไม่พอ ขาดอีก 80.00 ลิตร');
  });

  it("explains over-capacity with the excess", () => {
    expect(
      fuelErrorMessage({
        message: "FUEL_OVER_CAPACITY",
        details: detail({ depot_name: "คลัง A", balance_after: 1250.5, capacity: 1000 }),
      })
    ).toBe('คลัง "คลัง A" จะเกินความจุ 1,000.00 ลิตร ไป 250.50 ลิตร');
  });

  it.each([
    ["FUEL_DEPOT_INACTIVE", { depot_name: "B" }, 'คลัง "B" ถูกปิดใช้งานแล้ว'],
    ["FUEL_VEHICLE_INACTIVE", {}, "รถคันนี้ถูกปลดระวางแล้ว"],
    ["FUEL_TYPE_INACTIVE", {}, "ชนิดน้ำมันนี้ถูกปิดใช้งานแล้ว"],
    ["FUEL_TYPE_LOCKED", { depot_name: "B" }, 'เปลี่ยนชนิดน้ำมันของคลัง "B" ไม่ได้ เพราะมีรายการรับหรือจ่ายแล้ว'],
    ["FUEL_DEPOT_HAS_RECORDS", { depot_name: "B" }, 'ลบคลัง "B" ไม่ได้ เพราะมีรายการรับหรือจ่ายแล้ว ให้ปิดใช้งานแทน'],
    ["FUEL_TYPE_IN_USE", {}, "ลบชนิดน้ำมันนี้ไม่ได้ เพราะมีคลังใช้อยู่"],
    ["FUEL_NOT_FOUND", {}, "ไม่พบรายการนี้"],
  ])("maps %s", (message, d, expected) => {
    expect(fuelErrorMessage({ message, details: detail(d) })).toBe(expected);
  });

  it("maps Postgres constraint codes", () => {
    expect(fuelErrorMessage({ code: "23505", message: "duplicate key" })).toBe("ชื่อนี้ถูกใช้แล้ว");
    expect(fuelErrorMessage({ code: "23503", message: "fk" })).toBe("ไม่พบข้อมูลที่เลือก");
    expect(fuelErrorMessage({ code: "23514", message: "check" })).toBe("ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบตัวเลขอีกครั้ง");
  });

  it("falls back for unknown errors and unparseable details", () => {
    expect(fuelErrorMessage({ message: "boom", details: "not json" })).toBe("ไม่สามารถบันทึกข้อมูลน้ำมันได้");
  });
});

describe("toFuelError", () => {
  it("keeps the FUEL_ code and the Thai message", () => {
    const err = toFuelError({ message: "FUEL_NOT_FOUND" });
    expect(err).toBeInstanceOf(FuelError);
    expect(err.code).toBe("FUEL_NOT_FOUND");
    expect(err.message).toBe("ไม่พบรายการนี้");
  });

  it("uses the Postgres code when there is no FUEL_ code", () => {
    expect(toFuelError({ code: "23505", message: "dup" }).code).toBe("23505");
  });
});
```

- [ ] **Step 2: Run it and confirm it fails.** Run `npx vitest run tests/unit/fuel-errors.test.ts`. Expected: FAIL, because `@/lib/fuel/errors` cannot be resolved.

- [ ] **Step 3: Implement.**

```ts
/**
 * Maps errors raised by the `fuel_*` Postgres functions
 * (supabase/migrations/20260925090000_rebuild_fuel_module.sql) to Thai
 * messages. The functions raise `message = 'FUEL_<CODE>'` with a JSON
 * `detail`; PostgREST surfaces that as `{ message, details, code }`.
 */
export class FuelError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "FuelError";
  }
}

export interface DbError {
  code?: string;
  message: string;
  details?: string | null;
}

const litres = (value: unknown) =>
  Number(value ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseDetail(details: string | null | undefined): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed: unknown = JSON.parse(details);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function fuelErrorMessage(error: DbError): string {
  const detail = parseDetail(error.details);
  const depot = typeof detail.depot_name === "string" ? detail.depot_name : "";

  switch (error.message) {
    case "FUEL_INSUFFICIENT":
      return `คลัง "${depot}" มีน้ำมันไม่พอ ขาดอีก ${litres(-Number(detail.balance_after))} ลิตร`;
    case "FUEL_OVER_CAPACITY":
      return `คลัง "${depot}" จะเกินความจุ ${litres(detail.capacity)} ลิตร ไป ${litres(
        Number(detail.balance_after) - Number(detail.capacity)
      )} ลิตร`;
    case "FUEL_DEPOT_INACTIVE":
      return `คลัง "${depot}" ถูกปิดใช้งานแล้ว`;
    case "FUEL_VEHICLE_INACTIVE":
      return "รถคันนี้ถูกปลดระวางแล้ว";
    case "FUEL_TYPE_INACTIVE":
      return "ชนิดน้ำมันนี้ถูกปิดใช้งานแล้ว";
    case "FUEL_TYPE_LOCKED":
      return `เปลี่ยนชนิดน้ำมันของคลัง "${depot}" ไม่ได้ เพราะมีรายการรับหรือจ่ายแล้ว`;
    case "FUEL_DEPOT_HAS_RECORDS":
      return `ลบคลัง "${depot}" ไม่ได้ เพราะมีรายการรับหรือจ่ายแล้ว ให้ปิดใช้งานแทน`;
    case "FUEL_TYPE_IN_USE":
      return "ลบชนิดน้ำมันนี้ไม่ได้ เพราะมีคลังใช้อยู่";
    case "FUEL_NOT_FOUND":
      return "ไม่พบรายการนี้";
  }

  if (error.code === "23505") return "ชื่อนี้ถูกใช้แล้ว";
  if (error.code === "23503") return "ไม่พบข้อมูลที่เลือก";
  if (error.code === "23514") return "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบตัวเลขอีกครั้ง";
  return "ไม่สามารถบันทึกข้อมูลน้ำมันได้";
}

export function toFuelError(error: DbError): FuelError {
  const code = error.message.startsWith("FUEL_") ? error.message : (error.code ?? "UNKNOWN");
  return new FuelError(code, fuelErrorMessage(error));
}
```

- [ ] **Step 4: Run the test again.** Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add lib/fuel/errors.ts tests/unit/fuel-errors.test.ts
git commit -m "feat(fuel): map fuel DB errors to Thai messages

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Pure helpers — consumption, CSV, dates, audit diff

**Files:**
- Create: `lib/fuel/consumption.ts`, `lib/fuel/csv.ts`, `lib/fuel/dates.ts`, `lib/fuel/audit-diff.ts`
- Test: `tests/unit/fuel-consumption.test.ts`, `tests/unit/fuel-csv.test.ts`, `tests/unit/fuel-dates.test.ts`, `tests/unit/fuel-audit-diff.test.ts`

- [ ] **Step 1: Write the failing tests.**

`tests/unit/fuel-consumption.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { computeConsumption } from "@/lib/fuel/consumption";

const row = (id: string, litres: number, odometer: number | null) => ({
  id,
  issuedAt: `2026-09-0${id}T08:00:00Z`,
  litres,
  odometer,
});

describe("computeConsumption", () => {
  it("computes distance and km per litre from the previous reading", () => {
    const [a, b] = computeConsumption([row("1", 40, 10_000), row("2", 50, 10_600)], null);
    expect(a).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: false });
    expect(b).toMatchObject({ distance: 600, perLitre: 12, odometerWentBackwards: false });
  });

  it("uses the reading before the range for the first row", () => {
    const [a] = computeConsumption([row("1", 30, 10_450)], 10_000);
    expect(a).toMatchObject({ distance: 450, perLitre: 15 });
  });

  it("flags a backwards odometer and recovers from the new reading", () => {
    const [, b, c] = computeConsumption([row("1", 40, 10_000), row("2", 40, 9_000), row("3", 40, 9_400)], null);
    expect(b).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: true });
    expect(c).toMatchObject({ distance: 400, perLitre: 10 });
  });

  it("skips rows without a reading and keeps the last known one", () => {
    const [, b, c] = computeConsumption([row("1", 40, 10_000), row("2", 20, null), row("3", 40, 10_500)], null);
    expect(b).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: false });
    expect(c).toMatchObject({ distance: 500, perLitre: 12.5 });
  });

  it("rounds km per litre to two decimals", () => {
    const [, b] = computeConsumption([row("1", 40, 0), row("2", 3, 10)], null);
    expect(b.perLitre).toBe(3.33);
  });
});
```

`tests/unit/fuel-csv.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { toCsv } from "@/lib/fuel/csv";

describe("toCsv", () => {
  it("prefixes a BOM, uses CRLF and ends with a newline", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("﻿a,b\r\n1,x\r\n");
  });

  it("quotes cells containing commas, quotes or newlines", () => {
    expect(toCsv(["v"], [['a,b'], ['say "hi"'], ["line\nbreak"]])).toBe(
      '﻿v\r\n"a,b"\r\n"say ""hi"""\r\n"line\nbreak"\r\n'
    );
  });

  it("renders null and undefined as empty cells", () => {
    expect(toCsv(["a", "b", "c"], [[null, undefined, 0]])).toBe("﻿a,b,c\r\n,,0\r\n");
  });
});
```

`tests/unit/fuel-dates.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { bangkokDayRange, bangkokMonthRange, defaultDayRange, isMonth, isYmd } from "@/lib/fuel/dates";

describe("fuel dates", () => {
  it("turns an inclusive Bangkok day range into half-open ISO bounds", () => {
    expect(bangkokDayRange("2026-09-01", "2026-09-30")).toEqual({
      fromIso: "2026-08-31T17:00:00.000Z",
      toIso: "2026-09-30T17:00:00.000Z",
    });
  });

  it("turns a month into ISO bounds", () => {
    expect(bangkokMonthRange("2026-12")).toEqual({
      fromIso: "2026-11-30T17:00:00.000Z",
      toIso: "2026-12-31T17:00:00.000Z",
    });
  });

  it("defaults to the last 30 days ending today", () => {
    expect(defaultDayRange("2026-09-24")).toEqual({ from: "2026-08-26", to: "2026-09-24" });
  });

  it("validates formats", () => {
    expect(isYmd("2026-02-30")).toBe(false);
    expect(isYmd("2026-02-28")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-09")).toBe(true);
  });
});
```

`tests/unit/fuel-audit-diff.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { diffAuditData } from "@/lib/fuel/audit-diff";

describe("diffAuditData", () => {
  it("lists only changed fields, sorted, ignoring bookkeeping columns", () => {
    expect(
      diffAuditData(
        { id: "1", litres: 10, note: null, updated_at: "a", updated_by: "x" },
        { id: "1", litres: 12, note: "fix", updated_at: "b", updated_by: "y" }
      )
    ).toEqual([
      { field: "litres", before: 10, after: 12 },
      { field: "note", before: null, after: "fix" },
    ]);
  });

  it("treats a missing side as null (insert/delete)", () => {
    expect(diffAuditData(null, { id: "1", litres: 5 })).toEqual([
      { field: "id", before: null, after: "1" },
      { field: "litres", before: null, after: 5 },
    ]);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npx vitest run tests/unit/fuel-consumption.test.ts tests/unit/fuel-csv.test.ts tests/unit/fuel-dates.test.ts tests/unit/fuel-audit-diff.test.ts`. Expected: FAIL, because the modules do not exist yet.

- [ ] **Step 3: Implement the four modules.**

`lib/fuel/consumption.ts`:
```ts
/**
 * Per-vehicle fuel consumption between consecutive Fuel Issues, using the
 * "distance since previous reading ÷ litres at this fill" method. Rows must
 * be sorted by issuedAt ascending. Pure.
 */
export interface ConsumptionInput {
  id: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
}

export interface ConsumptionRow extends ConsumptionInput {
  distance: number | null;
  perLitre: number | null;
  odometerWentBackwards: boolean;
}

export function computeConsumption(
  rows: readonly ConsumptionInput[],
  previousOdometer: number | null
): ConsumptionRow[] {
  let last = previousOdometer;

  return rows.map((row) => {
    if (row.odometer === null) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: false };
    }

    const prior = last;
    last = row.odometer;

    if (prior === null) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: false };
    }

    const distance = row.odometer - prior;
    if (distance < 0) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: true };
    }

    const perLitre = row.litres > 0 ? Math.round((distance / row.litres) * 100) / 100 : null;
    return { ...row, distance, perLitre, odometerWentBackwards: false };
  });
}
```

`lib/fuel/csv.ts`:
```ts
/** CSV for Excel: UTF-8 BOM (so Thai renders), CRLF line endings. Pure. */
export type CsvCell = string | number | null | undefined;

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: readonly string[], rows: readonly CsvCell[][]): string {
  return "﻿" + [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
```

`lib/fuel/dates.ts`:
```ts
/**
 * Fuel screens filter by Bangkok calendar days/months; the DB stores
 * timestamptz. These convert to half-open ISO bounds [fromIso, toIso). Pure.
 */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM = /^(\d{4})-(\d{2})$/;

export function isYmd(value: string): boolean {
  const m = YMD.exec(value);
  if (!m) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isMonth(value: string): boolean {
  const m = YM.exec(value);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function bangkokMidnightIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00+07:00`).toISOString();
}

/** Inclusive Bangkok days `from`..`to`. */
export function bangkokDayRange(from: string, to: string) {
  return { fromIso: bangkokMidnightIso(from), toIso: bangkokMidnightIso(addDays(to, 1)) };
}

/** `month` is `YYYY-MM`. */
export function bangkokMonthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { fromIso: bangkokMidnightIso(`${month}-01`), toIso: bangkokMidnightIso(`${next}-01`) };
}

export function defaultDayRange(today: string) {
  return { from: addDays(today, -29), to: today };
}
```

`lib/fuel/audit-diff.ts`:
```ts
/** Field-level changes between two audit snapshots. Pure. */
export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}

const IGNORED = new Set(["created_at", "created_by", "updated_at", "updated_by"]);

export function diffAuditData(
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null
): AuditChange[] {
  const keys = new Set([...Object.keys(oldData ?? {}), ...Object.keys(newData ?? {})]);

  return [...keys]
    .filter((key) => !IGNORED.has(key))
    .sort()
    .flatMap((field) => {
      const before = oldData?.[field] ?? null;
      const after = newData?.[field] ?? null;
      return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ field, before, after }];
    });
}
```

- [ ] **Step 4: Run the tests again.** Use the same command as Step 2. Expected: all PASS.

- [ ] **Step 5: Commit.**

```bash
git add lib/fuel/consumption.ts lib/fuel/csv.ts lib/fuel/dates.ts lib/fuel/audit-diff.ts tests/unit/fuel-consumption.test.ts tests/unit/fuel-csv.test.ts tests/unit/fuel-dates.test.ts tests/unit/fuel-audit-diff.test.ts
git commit -m "feat(fuel): add pure helpers for consumption, CSV, dates and audit diff

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Access layer and integration test helpers

**Files:**
- Create: `lib/fuel/access.ts`, `tests/integration/fuel-helpers.ts`

These files have no behavior of their own to test. Tasks 6–9 exercise them.

- [ ] **Step 1: Write `lib/fuel/access.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError, requirePermission, type Action } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { toFuelError } from "./errors";

export { PermissionDeniedError } from "@/lib/permissions";

/**
 * Fuel module gates (docs/superpowers/specs/2026-09-24-fuel-depot-rebuild-design.md).
 * `fuel_stock` covers depots, fuel types and receipts; `fuel_records` covers
 * issues. Reads go through the caller's client so RLS is a second gate.
 * Writes go through the `fuel_*` Postgres functions on the service-role
 * client (those functions are revoked from `authenticated`), passing the
 * caller's profile id as `p_actor` for the audit log.
 */
export type FuelResource = "fuel_stock" | "fuel_records";

/** Throws PermissionDeniedError; returns the caller's profile id. */
export async function requireFuel(
  supabase: SupabaseClient,
  resource: FuelResource,
  action: Action
): Promise<string> {
  const profile = await requirePermission(supabase, resource, action);
  if (!profile) throw new PermissionDeniedError(resource, action);
  return profile.id;
}

/** Depots and fuel types are visible to anyone who can read either resource. */
export async function requireAnyFuelRead(supabase: SupabaseClient): Promise<string> {
  try {
    return await requireFuel(supabase, "fuel_stock", "read");
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return requireFuel(supabase, "fuel_records", "read");
    }
    throw err;
  }
}

export async function callFuelRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createServiceRoleSupabaseClient().rpc(fn, args);
  if (error) throw toFuelError(error);
  return data as T;
}

export function serviceRole() {
  return createServiceRoleSupabaseClient();
}
```

- [ ] **Step 2: Write `tests/integration/fuel-helpers.ts`.** The name does not match `*.test.ts`, so Vitest will not run it as a test.

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import type { Action } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Shared seeding for tests/integration/fuel-*.test.ts. Local Supabase only. */
export const PASSWORD = "Fuel-test-password-1";

export function unique(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedProfile(role: "owner" | "admin") {
  const admin = createServiceRoleSupabaseClient();
  const username = unique(`fuel-${role}`);
  const { data, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  const { error: profileError } = await admin
    .from("profiles")
    .insert({ id: data.user.id, username, role, display_name: username });
  if (profileError) throw profileError;
  return { id: data.user.id, username };
}

async function signIn(username: string): Promise<SupabaseClient> {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, PASSWORD, supabase);
  return supabase;
}

export async function ownerSession() {
  const { id, username } = await seedProfile("owner");
  return { id, supabase: await signIn(username) };
}

export async function adminSession(grants: Array<[resource: "fuel_stock" | "fuel_records", action: Action]>) {
  const { id, username } = await seedProfile("admin");
  if (grants.length) {
    const { error } = await createServiceRoleSupabaseClient()
      .from("permission_grants")
      .insert(grants.map(([resource, action]) => ({ admin_id: id, resource, action, granted: true })));
    if (error) throw error;
  }
  return { id, supabase: await signIn(username) };
}

export async function seedFuelType(name = unique("น้ำมัน")) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("fuel_types")
    .insert({ name })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed fuel type failed");
  return data.id as string;
}

export async function seedPerson() {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("people")
    .insert({ first_name: unique("ชื่อ"), last_name: "ทดสอบ" })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed person failed");
  return data.id as string;
}

export async function seedVehicle(isActive = true) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("vehicles")
    .insert({
      brand: "Isuzu",
      model: "D-Max",
      license_plate: unique("ทท"),
      vehicle_type: "pickup",
      is_active: isActive,
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("seed vehicle failed");
  return data.id as string;
}
```

- [ ] **Step 3: Typecheck.** Run `npx tsc --noEmit`. Expected: exit 0.

- [ ] **Step 4: Commit.**

```bash
git add lib/fuel/access.ts tests/integration/fuel-helpers.ts
git commit -m "feat(fuel): add permission gates, RPC caller and test seeding helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Fuel types and depots

**Files:**
- Create: `lib/fuel/fuel-types.ts`, `lib/fuel/depots.ts`
- Test: `tests/integration/fuel-depots.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { deleteFuelType, listFuelTypes, saveFuelType } from "@/lib/fuel/fuel-types";
import { deleteDepot, getDepot, listDepots, saveDepot, setDepotActive } from "@/lib/fuel/depots";
import { saveReceipt } from "@/lib/fuel/receipts";
import { FuelError } from "@/lib/fuel/errors";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { adminSession, ownerSession, seedFuelType, unique } from "./fuel-helpers";

const depotInput = (fuelTypeId: string, overrides: Partial<Parameters<typeof saveDepot>[1]> = {}) => ({
  name: unique("คลัง"),
  fuelTypeId,
  capacityLitres: 1000,
  lowStockLitres: 100,
  openingBalanceLitres: 200,
  isActive: true,
  ...overrides,
});

describe("fuel types", () => {
  it("creates, renames and deletes a fuel type", async () => {
    const { supabase } = await ownerSession();
    const id = await saveFuelType(supabase, { name: unique("แก๊สโซฮอล์"), isActive: true });
    await saveFuelType(supabase, { id, name: "เปลี่ยนชื่อ " + id.slice(0, 4), isActive: true });
    expect((await listFuelTypes(supabase)).find((t) => t.id === id)?.name).toMatch(/^เปลี่ยนชื่อ/);
    await deleteFuelType(supabase, id);
    expect((await listFuelTypes(supabase, { includeInactive: true })).some((t) => t.id === id)).toBe(false);
  });

  it("refuses to delete a fuel type used by a depot", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    await saveDepot(supabase, depotInput(typeId));
    await expect(deleteFuelType(supabase, typeId)).rejects.toMatchObject({ code: "FUEL_TYPE_IN_USE" });
  });
});

describe("depots", () => {
  it("creates a depot and reports its balance", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const id = await saveDepot(supabase, depotInput(typeId, { openingBalanceLitres: 50 }));
    const depot = await getDepot(supabase, id);
    expect(depot).toMatchObject({ balanceLitres: 50, capacityLitres: 1000, isLow: true, isActive: true });
    expect((await listDepots(supabase)).some((d) => d.id === id)).toBe(true);
  });

  it("rejects an opening balance above capacity", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    await expect(
      saveDepot(supabase, depotInput(typeId, { capacityLitres: 100, openingBalanceLitres: 150 }))
    ).rejects.toMatchObject({ code: "FUEL_OVER_CAPACITY" });
  });

  it("rejects shrinking capacity below the current balance", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const input = depotInput(typeId, { openingBalanceLitres: 500 });
    const id = await saveDepot(supabase, input);
    await expect(saveDepot(supabase, { ...input, id, capacityLitres: 400 })).rejects.toBeInstanceOf(FuelError);
  });

  it("locks the fuel type once the depot has records, and blocks delete", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const otherTypeId = await seedFuelType();
    const input = depotInput(typeId);
    const id = await saveDepot(supabase, input);
    await saveReceipt(supabase, {
      depotId: id,
      receivedAt: new Date().toISOString(),
      litres: 10,
      unitPrice: 30,
      supplierName: null,
      documentNo: null,
      attachmentPath: null,
      note: null,
    });
    await expect(saveDepot(supabase, { ...input, id, fuelTypeId: otherTypeId })).rejects.toMatchObject({
      code: "FUEL_TYPE_LOCKED",
    });
    await expect(deleteDepot(supabase, id)).rejects.toMatchObject({ code: "FUEL_DEPOT_HAS_RECORDS" });
  });

  it("deletes an empty depot and deactivates/reactivates a depot", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const emptyId = await saveDepot(supabase, depotInput(typeId));
    await deleteDepot(supabase, emptyId);
    expect(await getDepot(supabase, emptyId)).toBeNull();

    const id = await saveDepot(supabase, depotInput(typeId));
    await setDepotActive(supabase, id, false);
    expect((await listDepots(supabase)).some((d) => d.id === id)).toBe(false);
    expect((await listDepots(supabase, { includeInactive: true })).some((d) => d.id === id)).toBe(true);
    await setDepotActive(supabase, id, true);
    expect((await getDepot(supabase, id))?.isActive).toBe(true);
  });

  it("writes audit rows with the acting admin", async () => {
    const { id: ownerId, supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const input = depotInput(typeId);
    const depotId = await saveDepot(supabase, input);
    await saveDepot(supabase, { ...input, id: depotId, lowStockLitres: 150 });
    const { data } = await createServiceRoleSupabaseClient()
      .from("fuel_audit_log")
      .select("action, changed_by, old_data, new_data")
      .eq("table_name", "fuel_depots")
      .eq("row_id", depotId)
      .order("id");
    expect(data?.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(data?.every((r) => r.changed_by === ownerId)).toBe(true);
    expect(Number(data?.[1].old_data.low_stock_litres)).toBe(100);
    expect(Number(data?.[1].new_data.low_stock_litres)).toBe(150);
  });

  it("enforces fuel_stock permissions", async () => {
    const { supabase: reader } = await adminSession([["fuel_records", "read"]]);
    await expect(listDepots(reader)).resolves.toBeInstanceOf(Array);
    await expect(saveDepot(reader, depotInput(await seedFuelType()))).rejects.toBeInstanceOf(PermissionDeniedError);

    const { supabase: nobody } = await adminSession([]);
    await expect(listDepots(nobody)).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("RLS hides depots from an admin without fuel grants even through a raw query", async () => {
    const { supabase: owner } = await ownerSession();
    await saveDepot(owner, depotInput(await seedFuelType()));
    const { supabase: nobody } = await adminSession([]);
    const { data } = await nobody.from("fuel_depots").select("id");
    expect(data ?? []).toEqual([]);
    const { error } = await nobody.rpc("fuel_delete_depot", { p_actor: null, p_id: crypto.randomUUID() });
    expect(error).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails.** Run `npx vitest run tests/integration/fuel-depots.test.ts`. Expected: FAIL, because `@/lib/fuel/fuel-types`, `@/lib/fuel/depots` and `@/lib/fuel/receipts` do not exist yet. Steps 3–3c create them.

- [ ] **Step 3: Implement `lib/fuel/fuel-types.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireAnyFuelRead, requireFuel } from "./access";

export interface FuelType {
  id: string;
  name: string;
  isActive: boolean;
}

export async function listFuelTypes(
  supabase: SupabaseClient,
  options: { includeInactive?: boolean } = {}
): Promise<FuelType[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase.from("fuel_types").select("id, name, is_active").order("name");
  if (!options.includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: row.id, name: row.name, isActive: row.is_active }));
}

export async function saveFuelType(
  supabase: SupabaseClient,
  input: { id?: string | null; name: string; isActive: boolean }
): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อชนิดน้ำมัน");
  return callFuelRpc<string>("fuel_save_type", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_name: name,
    p_is_active: input.isActive,
  });
}

export async function deleteFuelType(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_type", { p_actor: actor, p_id: id });
}
```

- [ ] **Step 3b: Implement `lib/fuel/depots.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireAnyFuelRead, requireFuel, serviceRole } from "./access";

export interface FuelDepot {
  id: string;
  name: string;
  fuelTypeId: string;
  fuelTypeName: string;
  capacityLitres: number;
  lowStockLitres: number;
  openingBalanceLitres: number;
  isActive: boolean;
  receivedLitres: number;
  issuedLitres: number;
  balanceLitres: number;
  /** balance <= low-stock threshold */
  isLow: boolean;
}

export interface SaveDepotInput {
  id?: string | null;
  name: string;
  fuelTypeId: string;
  capacityLitres: number;
  lowStockLitres: number;
  openingBalanceLitres: number;
  isActive: boolean;
}

export interface LedgerRow {
  kind: "receipt" | "issue";
  id: string;
  depotId: string;
  depotName: string;
  occurredAt: string;
  deltaLitres: number;
  runningBalance: number;
  label: string;
  hasFile: boolean;
  recordedBy: string | null;
}

const DEPOT_COLUMNS =
  "id, name, fuel_type_id, capacity_litres, low_stock_litres, opening_balance_litres, is_active, fuel_types(name)";

interface DepotRow {
  id: string;
  name: string;
  fuel_type_id: string;
  capacity_litres: number;
  low_stock_litres: number;
  opening_balance_litres: number;
  is_active: boolean;
  fuel_types: { name: string } | null;
}

interface BalanceRow {
  depot_id: string;
  received_litres: number;
  issued_litres: number;
  balance_litres: number;
}

async function readBalances(ids: string[]): Promise<Map<string, BalanceRow>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await serviceRole()
    .from("fuel_depot_balances")
    .select("depot_id, received_litres, issued_litres, balance_litres")
    .in("depot_id", ids);
  if (error) throw new Error(error.message);
  return new Map((data as BalanceRow[]).map((row) => [row.depot_id, row]));
}

function toDepot(row: DepotRow, balance: BalanceRow | undefined): FuelDepot {
  const balanceLitres = Number(balance?.balance_litres ?? row.opening_balance_litres);
  const lowStockLitres = Number(row.low_stock_litres);
  return {
    id: row.id,
    name: row.name,
    fuelTypeId: row.fuel_type_id,
    fuelTypeName: row.fuel_types?.name ?? "",
    capacityLitres: Number(row.capacity_litres),
    lowStockLitres,
    openingBalanceLitres: Number(row.opening_balance_litres),
    isActive: row.is_active,
    receivedLitres: Number(balance?.received_litres ?? 0),
    issuedLitres: Number(balance?.issued_litres ?? 0),
    balanceLitres,
    isLow: balanceLitres <= lowStockLitres,
  };
}

/** Requires `fuel_stock:read` or `fuel_records:read`. Active depots unless includeInactive. */
export async function listDepots(
  supabase: SupabaseClient,
  options: { includeInactive?: boolean } = {}
): Promise<FuelDepot[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase.from("fuel_depots").select(DEPOT_COLUMNS).order("name");
  if (!options.includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as DepotRow[];
  const balances = await readBalances(rows.map((row) => row.id));
  return rows.map((row) => toDepot(row, balances.get(row.id)));
}

export async function getDepot(supabase: SupabaseClient, id: string): Promise<FuelDepot | null> {
  await requireAnyFuelRead(supabase);
  const { data, error } = await supabase.from("fuel_depots").select(DEPOT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as DepotRow;
  return toDepot(row, (await readBalances([row.id])).get(row.id));
}

function requireNumber(value: number, message: string) {
  if (!Number.isFinite(value)) throw new Error(message);
  return value;
}

export async function saveDepot(supabase: SupabaseClient, input: SaveDepotInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อคลัง");
  if (!input.fuelTypeId) throw new Error("กรุณาเลือกชนิดน้ำมัน");
  const capacity = requireNumber(input.capacityLitres, "กรุณากรอกความจุ");
  if (capacity <= 0) throw new Error("ความจุต้องมากกว่า 0");
  const lowStock = requireNumber(input.lowStockLitres, "กรุณากรอกจุดเตือน");
  const opening = requireNumber(input.openingBalanceLitres, "กรุณากรอกยอดยกมา");
  if (lowStock < 0 || opening < 0) throw new Error("ตัวเลขต้องไม่ติดลบ");

  return callFuelRpc<string>("fuel_save_depot", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_name: name,
    p_fuel_type_id: input.fuelTypeId,
    p_capacity: capacity,
    p_low_stock: lowStock,
    p_opening: opening,
    p_is_active: input.isActive,
  });
}

export async function setDepotActive(supabase: SupabaseClient, id: string, isActive: boolean): Promise<void> {
  const depot = await getDepot(supabase, id);
  if (!depot) throw new Error("ไม่พบคลังนี้");
  await saveDepot(supabase, { ...depot, id, isActive });
}

export async function deleteDepot(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_depot", { p_actor: actor, p_id: id });
}

interface LedgerDbRow {
  kind: "receipt" | "issue";
  id: string;
  depot_id: string;
  depot_name: string;
  occurred_at: string;
  delta_litres: number;
  running_balance: number;
  label: string | null;
  has_file: boolean;
  recorded_by: string | null;
}

/**
 * Receipts and issues with a per-depot running balance. Requires
 * `fuel_stock:read`: the ledger is a stock view, so it shows issue litres
 * and vehicle plates to stock readers too.
 */
export async function listLedger(
  supabase: SupabaseClient,
  options: { depotId?: string | null; fromIso: string; toIso: string; limit?: number }
): Promise<LedgerRow[]> {
  await requireFuel(supabase, "fuel_stock", "read");
  const rows = await callFuelRpc<LedgerDbRow[]>("fuel_ledger", {
    p_depot_id: options.depotId ?? null,
    p_from: options.fromIso,
    p_to: options.toIso,
    p_limit: options.limit ?? 5000,
  });
  return (rows ?? []).map((row) => ({
    kind: row.kind,
    id: row.id,
    depotId: row.depot_id,
    depotName: row.depot_name,
    occurredAt: row.occurred_at,
    deltaLitres: Number(row.delta_litres),
    runningBalance: Number(row.running_balance),
    label: row.label ?? "",
    hasFile: row.has_file,
    recordedBy: row.recorded_by,
  }));
}
```

- [ ] **Step 3c: Build a minimal `lib/fuel/receipts.ts`** so the test compiles. Task 7 replaces it with the full module and its own tests.

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface SaveReceiptInput {
  id?: string | null;
  depotId: string;
  receivedAt: string;
  litres: number;
  unitPrice: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  note: string | null;
}

export async function saveReceipt(supabase: SupabaseClient, input: SaveReceiptInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  return callFuelRpc<string>("fuel_save_receipt", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_received_at: input.receivedAt,
    p_litres: input.litres,
    p_unit_price: input.unitPrice,
    p_supplier_name: input.supplierName,
    p_document_no: input.documentNo,
    p_attachment_path: input.attachmentPath,
    p_note: input.note,
  });
}
```

- [ ] **Step 4: Run the test again.** Use the command from Step 2. Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add lib/fuel/fuel-types.ts lib/fuel/depots.ts lib/fuel/receipts.ts tests/integration/fuel-depots.test.ts
git commit -m "feat(fuel): add fuel type and depot services

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Receipts

**Files:**
- Modify: `lib/fuel/receipts.ts`, replacing the Task 6 stub entirely
- Test: `tests/integration/fuel-receipts.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import {
  deleteReceipt,
  findReceiptsByDocumentNo,
  getReceipt,
  saveReceipt,
  type SaveReceiptInput,
} from "@/lib/fuel/receipts";
import { saveIssue } from "@/lib/fuel/issues";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function setup(capacity = 1000, opening = 0) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: capacity,
    lowStockLitres: 0,
    openingBalanceLitres: opening,
    isActive: true,
  });
  return { supabase, depotId };
}

const receipt = (depotId: string, overrides: Partial<SaveReceiptInput> = {}): SaveReceiptInput => ({
  depotId,
  receivedAt: "2026-09-20T03:00:00.000Z",
  litres: 100,
  unitPrice: 31.4567,
  supplierName: "  ปตท.  ",
  documentNo: null,
  attachmentPath: null,
  note: null,
  ...overrides,
});

describe("fuel receipts", () => {
  it("adds stock and calculates the total to two decimals", async () => {
    const { supabase, depotId } = await setup();
    const id = await saveReceipt(supabase, receipt(depotId));
    expect(await getReceipt(supabase, id)).toMatchObject({
      litres: 100,
      unitPrice: 31.4567,
      totalAmount: 3145.67,
      supplierName: "ปตท.",
    });
    expect((await getDepot(supabase, depotId))?.balanceLitres).toBe(100);
  });

  it("rejects a receipt beyond capacity", async () => {
    const { supabase, depotId } = await setup(100, 50);
    await expect(saveReceipt(supabase, receipt(depotId, { litres: 60 }))).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
      message: expect.stringContaining("10.00 ลิตร"),
    });
  });

  it("re-checks both depots when an edit moves the receipt", async () => {
    const { supabase, depotId: a } = await setup(1000, 0);
    const b = await saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId: await seedFuelType(),
      capacityLitres: 50,
      lowStockLitres: 0,
      openingBalanceLitres: 0,
      isActive: true,
    });
    const id = await saveReceipt(supabase, receipt(a, { litres: 100 }));
    await expect(saveReceipt(supabase, receipt(b, { id, litres: 100 }))).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
    });
    expect((await getReceipt(supabase, id))?.depotId).toBe(a);
  });

  it("blocks deleting a receipt whose fuel was already issued", async () => {
    const { supabase, depotId } = await setup();
    const receiptId = await saveReceipt(supabase, receipt(depotId, { litres: 100 }));
    await saveIssue(supabase, {
      depotId,
      vehicleId: await seedVehicle(),
      employeeId: await seedPerson(),
      issuedAt: "2026-09-21T03:00:00.000Z",
      litres: 80,
      odometer: null,
      photoPath: null,
      note: null,
    });
    await expect(deleteReceipt(supabase, receiptId)).rejects.toMatchObject({ code: "FUEL_INSUFFICIENT" });
  });

  it("deletes a receipt and records the audit row", async () => {
    const { supabase, depotId } = await setup();
    const id = await saveReceipt(supabase, receipt(depotId));
    await deleteReceipt(supabase, id);
    expect(await getReceipt(supabase, id)).toBeNull();
    expect((await getDepot(supabase, depotId))?.balanceLitres).toBe(0);
  });

  it("finds receipts with the same document number, excluding the one being edited", async () => {
    const { supabase, depotId } = await setup();
    const doc = unique("INV");
    const first = await saveReceipt(supabase, receipt(depotId, { documentNo: doc }));
    const second = await saveReceipt(supabase, receipt(depotId, { documentNo: doc.toLowerCase(), litres: 5 }));
    expect((await findReceiptsByDocumentNo(supabase, doc)).map((r) => r.id).sort()).toEqual([first, second].sort());
    expect((await findReceiptsByDocumentNo(supabase, doc, first)).map((r) => r.id)).toEqual([second]);
  });

  it("rejects non-positive litres before calling the database", async () => {
    const { supabase, depotId } = await setup();
    await expect(saveReceipt(supabase, receipt(depotId, { litres: 0 }))).rejects.toThrow("จำนวนลิตรต้องมากกว่า 0");
  });

  it("requires fuel_stock permissions", async () => {
    const { depotId } = await setup();
    const { supabase: issuer } = await adminSession([["fuel_records", "create"], ["fuel_records", "read"]]);
    await expect(saveReceipt(issuer, receipt(depotId))).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails.** Run `npx vitest run tests/integration/fuel-receipts.test.ts`. Expected: FAIL at import, because `getReceipt`, `deleteReceipt`, `findReceiptsByDocumentNo` and `@/lib/fuel/issues` do not exist yet.

- [ ] **Step 3: Replace `lib/fuel/receipts.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface FuelReceipt {
  id: string;
  depotId: string;
  receivedAt: string;
  litres: number;
  unitPrice: number;
  totalAmount: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  note: string | null;
}

export interface SaveReceiptInput {
  id?: string | null;
  depotId: string;
  /** ISO timestamp */
  receivedAt: string;
  litres: number;
  unitPrice: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  note: string | null;
}

const COLUMNS =
  "id, depot_id, received_at, litres, unit_price, total_amount, supplier_name, document_no, attachment_path, note";

interface ReceiptRow {
  id: string;
  depot_id: string;
  received_at: string;
  litres: number;
  unit_price: number;
  total_amount: number;
  supplier_name: string | null;
  document_no: string | null;
  attachment_path: string | null;
  note: string | null;
}

function toReceipt(row: ReceiptRow): FuelReceipt {
  return {
    id: row.id,
    depotId: row.depot_id,
    receivedAt: row.received_at,
    litres: Number(row.litres),
    unitPrice: Number(row.unit_price),
    totalAmount: Number(row.total_amount),
    supplierName: row.supplier_name,
    documentNo: row.document_no,
    attachmentPath: row.attachment_path,
    note: row.note,
  };
}

export async function getReceipt(supabase: SupabaseClient, id: string): Promise<FuelReceipt | null> {
  await requireFuel(supabase, "fuel_stock", "read");
  const { data, error } = await supabase.from("fuel_receipts").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toReceipt(data as ReceiptRow) : null;
}

export async function saveReceipt(supabase: SupabaseClient, input: SaveReceiptInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  if (!input.depotId) throw new Error("กรุณาเลือกคลัง");
  if (!input.receivedAt || Number.isNaN(Date.parse(input.receivedAt))) throw new Error("กรุณาระบุวันเวลาที่รับ");
  if (!Number.isFinite(input.litres) || input.litres <= 0) throw new Error("จำนวนลิตรต้องมากกว่า 0");
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) throw new Error("ราคาต่อลิตรต้องไม่ติดลบ");

  return callFuelRpc<string>("fuel_save_receipt", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_received_at: input.receivedAt,
    p_litres: input.litres,
    p_unit_price: input.unitPrice,
    p_supplier_name: input.supplierName,
    p_document_no: input.documentNo,
    p_attachment_path: input.attachmentPath,
    p_note: input.note,
  });
}

export async function deleteReceipt(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_receipt", { p_actor: actor, p_id: id });
}

/**
 * Receipts sharing a document number (case-insensitive), for the duplicate
 * warning in the receipt modal. A duplicate never blocks saving.
 */
export async function findReceiptsByDocumentNo(
  supabase: SupabaseClient,
  documentNo: string,
  excludeId?: string | null
): Promise<Array<{ id: string; receivedAt: string; depotName: string }>> {
  await requireFuel(supabase, "fuel_stock", "read");
  const doc = documentNo.trim();
  if (!doc) return [];
  let query = supabase
    .from("fuel_receipts")
    .select("id, received_at, fuel_depots(name)")
    .ilike("document_no", doc.replace(/[\\%_]/g, (c) => `\\${c}`));
  if (excludeId) query = query.neq("id", excludeId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Array<{ id: string; received_at: string; fuel_depots: { name: string } | null }>).map(
    (row) => ({ id: row.id, receivedAt: row.received_at, depotName: row.fuel_depots?.name ?? "" })
  );
}
```

- [ ] **Step 4: Write a minimal `lib/fuel/issues.ts`** with only `saveIssue` and `SaveIssueInput`, so this test compiles. Task 8 replaces it.

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface SaveIssueInput {
  id?: string | null;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  note: string | null;
}

export async function saveIssue(supabase: SupabaseClient, input: SaveIssueInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_records", input.id ? "update" : "create");
  return callFuelRpc<string>("fuel_save_issue", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_vehicle_id: input.vehicleId,
    p_employee_id: input.employeeId,
    p_issued_at: input.issuedAt,
    p_litres: input.litres,
    p_odometer: input.odometer,
    p_photo_path: input.photoPath,
    p_note: input.note,
  });
}
```

- [ ] **Step 5: Run the test again.** Use the command from Step 2. Expected: PASS. Also rerun `npx vitest run tests/integration/fuel-depots.test.ts` and confirm it still passes.

- [ ] **Step 6: Commit.**

```bash
git add lib/fuel/receipts.ts lib/fuel/issues.ts tests/integration/fuel-receipts.test.ts
git commit -m "feat(fuel): add fuel receipt service with capacity checks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Issues

**Files:**
- Modify: `lib/fuel/issues.ts`, replacing the stub entirely
- Test: `tests/integration/fuel-issues.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import {
  deleteIssue,
  getIssue,
  getLastOdometer,
  listIssueFormOptions,
  listVehicleHistory,
  saveIssue,
  type SaveIssueInput,
} from "@/lib/fuel/issues";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function setup(opening = 100, capacity = 1000) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: capacity,
    lowStockLitres: 0,
    openingBalanceLitres: opening,
    isActive: true,
  });
  return { supabase, depotId, vehicleId: await seedVehicle(), employeeId: await seedPerson() };
}

const issue = (
  ctx: { depotId: string; vehicleId: string; employeeId: string },
  overrides: Partial<SaveIssueInput> = {}
): SaveIssueInput => ({
  depotId: ctx.depotId,
  vehicleId: ctx.vehicleId,
  employeeId: ctx.employeeId,
  issuedAt: "2026-09-20T03:00:00.000Z",
  litres: 40,
  odometer: 10_000,
  photoPath: null,
  note: null,
  ...overrides,
});

describe("fuel issues", () => {
  it("deducts stock", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx));
    expect(await getIssue(ctx.supabase, id)).toMatchObject({ litres: 40, odometer: 10_000 });
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(60);
  });

  it("rejects issuing more than the balance", async () => {
    const ctx = await setup(30);
    await expect(saveIssue(ctx.supabase, issue(ctx, { litres: 40 }))).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
      message: expect.stringContaining("ขาดอีก 10.00 ลิตร"),
    });
  });

  it("never overdraws under concurrent issues", async () => {
    const ctx = await setup(100);
    const results = await Promise.allSettled([
      saveIssue(ctx.supabase, issue(ctx, { litres: 60 })),
      saveIssue(ctx.supabase, issue(ctx, { litres: 60 })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(40);
  });

  it("rejects retired vehicles and inactive depots for new issues", async () => {
    const ctx = await setup(100);
    await expect(saveIssue(ctx.supabase, issue(ctx, { vehicleId: await seedVehicle(false) }))).rejects.toMatchObject({
      code: "FUEL_VEHICLE_INACTIVE",
    });
    const depot = await getDepot(ctx.supabase, ctx.depotId);
    await saveDepot(ctx.supabase, { ...depot!, isActive: false });
    await expect(saveIssue(ctx.supabase, issue(ctx))).rejects.toMatchObject({ code: "FUEL_DEPOT_INACTIVE" });
  });

  it("edits litres and restores stock on delete", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx, { litres: 40 }));
    await saveIssue(ctx.supabase, issue(ctx, { id, litres: 70 }));
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(30);
    await deleteIssue(ctx.supabase, id);
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(100);
  });

  it("returns the last odometer and the per-vehicle history with consumption", async () => {
    const ctx = await setup(500);
    await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-08-30T03:00:00.000Z", odometer: 9_400 }));
    const a = await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-09-10T03:00:00.000Z", odometer: 10_000, litres: 50 }));
    await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-09-20T03:00:00.000Z", odometer: 10_600, litres: 50 }));

    expect(await getLastOdometer(ctx.supabase, ctx.vehicleId)).toBe(10_600);

    const history = await listVehicleHistory(ctx.supabase, ctx.vehicleId, {
      fromIso: "2026-09-01T00:00:00.000Z",
      toIso: "2026-10-01T00:00:00.000Z",
    });
    expect(history.map((h) => h.distance)).toEqual([600, 600]);
    expect(history.map((h) => h.perLitre)).toEqual([12, 12]);
    expect(history[0]).toMatchObject({ id: a });
  });

  it("offers active vehicles with their assignee and the employee list", async () => {
    const ctx = await setup();
    const options = await listIssueFormOptions(ctx.supabase);
    expect(options.vehicles.some((v) => v.id === ctx.vehicleId)).toBe(true);
    expect(options.employees.some((e) => e.id === ctx.employeeId)).toBe(true);
  });

  it("requires fuel_records permissions and hides issues from stock-only admins", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx));
    const { supabase: stockOnly } = await adminSession([["fuel_stock", "read"], ["fuel_stock", "create"]]);
    await expect(saveIssue(stockOnly, issue(ctx))).rejects.toBeInstanceOf(PermissionDeniedError);
    const { data } = await stockOnly.from("fuel_issues").select("id").eq("id", id);
    expect(data ?? []).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails.** Run `npx vitest run tests/integration/fuel-issues.test.ts`. Expected: FAIL at import.

- [ ] **Step 3: Replace `lib/fuel/issues.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel, serviceRole } from "./access";
import { computeConsumption, type ConsumptionRow } from "./consumption";

export interface FuelIssue {
  id: string;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  note: string | null;
}

export interface SaveIssueInput {
  id?: string | null;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  /** ISO timestamp */
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  note: string | null;
}

export interface VehicleOption {
  id: string;
  label: string;
  assignedEmployeeId: string | null;
}

export interface EmployeeOption {
  id: string;
  name: string;
}

export interface VehicleHistoryRow extends ConsumptionRow {
  depotName: string;
  employeeName: string;
}

const COLUMNS = "id, depot_id, vehicle_id, employee_id, issued_at, litres, odometer, photo_path, note";

interface IssueRow {
  id: string;
  depot_id: string;
  vehicle_id: string;
  employee_id: string;
  issued_at: string;
  litres: number;
  odometer: number | null;
  photo_path: string | null;
  note: string | null;
}

function toIssue(row: IssueRow): FuelIssue {
  return {
    id: row.id,
    depotId: row.depot_id,
    vehicleId: row.vehicle_id,
    employeeId: row.employee_id,
    issuedAt: row.issued_at,
    litres: Number(row.litres),
    odometer: row.odometer === null ? null : Number(row.odometer),
    photoPath: row.photo_path,
    note: row.note,
  };
}

function personName(p: { first_name: string | null; last_name: string | null; nickname?: string | null } | null) {
  if (!p) return "";
  const full = [p.first_name, p.last_name].filter(Boolean).join(" ");
  return p.nickname ? `${full} (${p.nickname})` : full;
}

export async function getIssue(supabase: SupabaseClient, id: string): Promise<FuelIssue | null> {
  await requireFuel(supabase, "fuel_records", "read");
  const { data, error } = await supabase.from("fuel_issues").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toIssue(data as IssueRow) : null;
}

export async function saveIssue(supabase: SupabaseClient, input: SaveIssueInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_records", input.id ? "update" : "create");
  if (!input.depotId) throw new Error("กรุณาเลือกคลัง");
  if (!input.vehicleId) throw new Error("กรุณาเลือกรถ");
  if (!input.employeeId) throw new Error("กรุณาเลือกผู้รับน้ำมัน");
  if (!input.issuedAt || Number.isNaN(Date.parse(input.issuedAt))) throw new Error("กรุณาระบุวันเวลาที่เติม");
  if (!Number.isFinite(input.litres) || input.litres <= 0) throw new Error("จำนวนลิตรต้องมากกว่า 0");
  if (input.odometer !== null && (!Number.isFinite(input.odometer) || input.odometer < 0)) {
    throw new Error("เลขไมล์ต้องไม่ติดลบ");
  }

  return callFuelRpc<string>("fuel_save_issue", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_vehicle_id: input.vehicleId,
    p_employee_id: input.employeeId,
    p_issued_at: input.issuedAt,
    p_litres: input.litres,
    p_odometer: input.odometer,
    p_photo_path: input.photoPath,
    p_note: input.note,
  });
}

export async function deleteIssue(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_records", "delete");
  await callFuelRpc<null>("fuel_delete_issue", { p_actor: actor, p_id: id });
}

/**
 * Vehicles and employees for the issue modal and the vehicle history picker.
 * Read with the service role after the `fuel_records:read` gate, because an
 * issuer is not guaranteed `vehicles:read` / `employees:read`.
 */
export async function listIssueFormOptions(
  supabase: SupabaseClient
): Promise<{ vehicles: VehicleOption[]; employees: EmployeeOption[] }> {
  await requireFuel(supabase, "fuel_records", "read");
  const admin = serviceRole();
  const [vehicles, people] = await Promise.all([
    admin
      .from("vehicles")
      .select("id, license_plate, brand, model, assigned_employee_id")
      .eq("is_active", true)
      .order("license_plate"),
    admin
      .from("people")
      .select("id, first_name, last_name, nickname")
      .is("anonymized_at", null)
      .order("first_name"),
  ]);
  if (vehicles.error) throw new Error(vehicles.error.message);
  if (people.error) throw new Error(people.error.message);

  return {
    vehicles: (vehicles.data ?? []).map((v) => ({
      id: v.id,
      label: `${v.license_plate} · ${v.brand} ${v.model}`,
      assignedEmployeeId: v.assigned_employee_id,
    })),
    employees: (people.data ?? []).map((p) => ({ id: p.id, name: personName(p) })),
  };
}

/** Latest recorded odometer for a vehicle, optionally ignoring the issue being edited. */
export async function getLastOdometer(
  supabase: SupabaseClient,
  vehicleId: string,
  excludeIssueId?: string | null
): Promise<number | null> {
  await requireFuel(supabase, "fuel_records", "read");
  let query = supabase
    .from("fuel_issues")
    .select("odometer")
    .eq("vehicle_id", vehicleId)
    .not("odometer", "is", null)
    .order("issued_at", { ascending: false })
    .limit(1);
  if (excludeIssueId) query = query.neq("id", excludeIssueId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data?.[0] ? Number(data[0].odometer) : null;
}

/** Issues for one vehicle in [fromIso, toIso), oldest first, with consumption figures. */
export async function listVehicleHistory(
  supabase: SupabaseClient,
  vehicleId: string,
  range: { fromIso: string; toIso: string }
): Promise<VehicleHistoryRow[]> {
  await requireFuel(supabase, "fuel_records", "read");

  const [rows, prior] = await Promise.all([
    supabase
      .from("fuel_issues")
      .select("id, issued_at, litres, odometer, employee_id, fuel_depots(name)")
      .eq("vehicle_id", vehicleId)
      .gte("issued_at", range.fromIso)
      .lt("issued_at", range.toIso)
      .order("issued_at", { ascending: true }),
    supabase
      .from("fuel_issues")
      .select("odometer")
      .eq("vehicle_id", vehicleId)
      .lt("issued_at", range.fromIso)
      .not("odometer", "is", null)
      .order("issued_at", { ascending: false })
      .limit(1),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  if (prior.error) throw new Error(prior.error.message);

  const data = (rows.data ?? []) as unknown as Array<{
    id: string;
    issued_at: string;
    litres: number;
    odometer: number | null;
    employee_id: string;
    fuel_depots: { name: string } | null;
  }>;

  const employeeIds = [...new Set(data.map((r) => r.employee_id))];
  const names = new Map<string, string>();
  if (employeeIds.length) {
    const { data: people, error } = await serviceRole()
      .from("people")
      .select("id, first_name, last_name, nickname")
      .in("id", employeeIds);
    if (error) throw new Error(error.message);
    for (const p of people ?? []) names.set(p.id, personName(p));
  }

  const consumption = computeConsumption(
    data.map((r) => ({
      id: r.id,
      issuedAt: r.issued_at,
      litres: Number(r.litres),
      odometer: r.odometer === null ? null : Number(r.odometer),
    })),
    prior.data?.[0] ? Number(prior.data[0].odometer) : null
  );

  return consumption.map((row, i) => ({
    ...row,
    depotName: data[i].fuel_depots?.name ?? "",
    employeeName: names.get(data[i].employee_id) ?? "",
  }));
}
```

- [ ] **Step 4: Run all fuel integration tests.** Run `npx vitest run tests/integration/fuel-depots.test.ts tests/integration/fuel-receipts.test.ts tests/integration/fuel-issues.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit.**

```bash
git add lib/fuel/issues.ts tests/integration/fuel-issues.test.ts
git commit -m "feat(fuel): add fuel issue service with vehicle history

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Ledger, reports, audit, attachments

**Files:**
- Create: `lib/fuel/reports.ts`, `lib/fuel/audit.ts`, `lib/fuel/attachments.ts`
- Test: `tests/integration/fuel-reports.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
import { describe, expect, it } from "vitest";
import { listLedger, saveDepot } from "@/lib/fuel/depots";
import { saveReceipt } from "@/lib/fuel/receipts";
import { saveIssue } from "@/lib/fuel/issues";
import { monthlySummary } from "@/lib/fuel/reports";
import { listAuditLog } from "@/lib/fuel/audit";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function seedMonth() {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: 5000,
    lowStockLitres: 0,
    openingBalanceLitres: 100,
    isActive: true,
  });
  const base = { supplierName: null, documentNo: null, attachmentPath: null, note: null };
  // 2026-08-31 23:30 Bangkok = August; 2026-09-01 00:30 Bangkok = September
  await saveReceipt(supabase, { ...base, depotId, receivedAt: "2026-08-31T16:30:00.000Z", litres: 200, unitPrice: 30 });
  await saveReceipt(supabase, { ...base, depotId, receivedAt: "2026-08-31T17:30:00.000Z", litres: 1000, unitPrice: 31.5 });
  await saveIssue(supabase, {
    depotId,
    vehicleId: await seedVehicle(),
    employeeId: await seedPerson(),
    issuedAt: "2026-09-15T03:00:00.000Z",
    litres: 300,
    odometer: null,
    photoPath: null,
    note: null,
  });
  return { supabase, depotId };
}

describe("ledger", () => {
  it("returns newest first with a running balance that includes history before the range", async () => {
    const { supabase, depotId } = await seedMonth();
    const rows = await listLedger(supabase, {
      depotId,
      fromIso: "2026-08-31T17:00:00.000Z",
      toIso: "2026-09-30T17:00:00.000Z",
    });
    expect(rows.map((r) => [r.kind, r.deltaLitres, r.runningBalance])).toEqual([
      ["issue", -300, 1000],
      ["receipt", 1000, 1300],
    ]);
  });
});

describe("monthlySummary", () => {
  it("buckets by Bangkok month and computes the closing balance", async () => {
    const { supabase, depotId } = await seedMonth();
    const row = (await monthlySummary(supabase, "2026-09")).find((r) => r.depotId === depotId);
    expect(row).toMatchObject({ receivedLitres: 1000, receivedAmount: 31500, issuedLitres: 300, closingBalance: 1000 });
    const aug = (await monthlySummary(supabase, "2026-08")).find((r) => r.depotId === depotId);
    expect(aug).toMatchObject({ receivedLitres: 200, issuedLitres: 0, closingBalance: 300 });
  });

  it("needs both fuel_stock:read and fuel_records:read", async () => {
    const { supabase } = await adminSession([["fuel_stock", "read"]]);
    await expect(monthlySummary(supabase, "2026-09")).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("audit log", () => {
  it("lists changes with the actor name and field diff", async () => {
    const { supabase, depotId } = await seedMonth();
    const rows = await listAuditLog(supabase, {
      fromIso: new Date(Date.now() - 60_000).toISOString(),
      toIso: new Date(Date.now() + 60_000).toISOString(),
      table: "fuel_depots",
    });
    const insert = rows.find((r) => r.rowId === depotId && r.action === "insert");
    expect(insert?.changedByName).toMatch(/^fuel-owner-/);
    expect(insert?.changes.some((c) => c.field === "capacity_litres")).toBe(true);
  });

  it("hides issue audit rows from stock-only readers", async () => {
    await seedMonth();
    const { supabase } = await adminSession([["fuel_stock", "read"]]);
    const rows = await listAuditLog(supabase, {
      fromIso: new Date(Date.now() - 60_000).toISOString(),
      toIso: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(rows.some((r) => r.tableName === "fuel_issues")).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails.** Run `npx vitest run tests/integration/fuel-reports.test.ts`. Expected: FAIL, because the reports and audit modules are missing.

- [ ] **Step 3: Implement `lib/fuel/reports.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";
import { toCsv } from "./csv";

export interface MonthlyDepotSummary {
  depotId: string;
  depotName: string;
  fuelTypeName: string;
  isActive: boolean;
  receivedLitres: number;
  receivedAmount: number;
  issuedLitres: number;
  closingBalance: number;
}

interface SummaryRow {
  depot_id: string;
  depot_name: string;
  fuel_type_name: string;
  is_active: boolean;
  received_litres: number;
  received_amount: number;
  issued_litres: number;
  closing_balance: number;
}

/** `month` is `YYYY-MM` (Bangkok). Requires fuel_stock:read and fuel_records:read. */
export async function monthlySummary(supabase: SupabaseClient, month: string): Promise<MonthlyDepotSummary[]> {
  await requireFuel(supabase, "fuel_stock", "read");
  await requireFuel(supabase, "fuel_records", "read");
  const rows = await callFuelRpc<SummaryRow[]>("fuel_monthly_summary", { p_month: `${month}-01` });
  return (rows ?? []).map((row) => ({
    depotId: row.depot_id,
    depotName: row.depot_name,
    fuelTypeName: row.fuel_type_name,
    isActive: row.is_active,
    receivedLitres: Number(row.received_litres),
    receivedAmount: Number(row.received_amount),
    issuedLitres: Number(row.issued_litres),
    closingBalance: Number(row.closing_balance),
  }));
}

export function monthlySummaryCsv(rows: MonthlyDepotSummary[]): string {
  return toCsv(
    ["คลัง", "ชนิดน้ำมัน", "รับเข้า (ลิตร)", "รับเข้า (บาท)", "จ่ายออก (ลิตร)", "คงเหลือปลายเดือน (ลิตร)"],
    rows.map((r) => [
      r.depotName,
      r.fuelTypeName,
      r.receivedLitres.toFixed(2),
      r.receivedAmount.toFixed(2),
      r.issuedLitres.toFixed(2),
      r.closingBalance.toFixed(2),
    ])
  );
}
```

- [ ] **Step 4: Implement `lib/fuel/audit.ts`.**

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAnyFuelRead, serviceRole } from "./access";
import { diffAuditData, type AuditChange } from "./audit-diff";

export const AUDIT_TABLES = ["fuel_types", "fuel_depots", "fuel_receipts", "fuel_issues"] as const;
export type AuditTable = (typeof AUDIT_TABLES)[number];

export const AUDIT_TABLE_LABELS: Record<AuditTable, string> = {
  fuel_types: "ชนิดน้ำมัน",
  fuel_depots: "คลัง",
  fuel_receipts: "รับน้ำมัน",
  fuel_issues: "จ่ายน้ำมัน",
};

export interface AuditEntry {
  id: number;
  tableName: AuditTable;
  rowId: string;
  action: "insert" | "update" | "delete";
  changedAt: string;
  changedByName: string | null;
  changes: AuditChange[];
}

/**
 * Newest first. RLS limits rows to the tables the caller may read
 * (issue rows need fuel_records:read; everything else fuel_stock:read).
 */
export async function listAuditLog(
  supabase: SupabaseClient,
  options: { fromIso: string; toIso: string; table?: AuditTable | null; limit?: number }
): Promise<AuditEntry[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase
    .from("fuel_audit_log")
    .select("id, table_name, row_id, action, old_data, new_data, changed_by, changed_at")
    .gte("changed_at", options.fromIso)
    .lt("changed_at", options.toIso)
    .order("id", { ascending: false })
    .limit(options.limit ?? 500);
  if (options.table) query = query.eq("table_name", options.table);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const actorIds = [...new Set(rows.map((r) => r.changed_by).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data: profiles, error: profileError } = await serviceRole()
      .from("profiles")
      .select("id, username, display_name")
      .in("id", actorIds);
    if (profileError) throw new Error(profileError.message);
    for (const p of profiles ?? []) names.set(p.id, p.display_name ?? p.username);
  }

  return rows.map((r) => ({
    id: r.id,
    tableName: r.table_name as AuditTable,
    rowId: r.row_id,
    action: r.action,
    changedAt: r.changed_at,
    changedByName: r.changed_by ? (names.get(r.changed_by) ?? null) : null,
    changes: diffAuditData(r.old_data, r.new_data),
  }));
}
```

- [ ] **Step 5: Implement `lib/fuel/attachments.ts`.** Upload and signed-URL paths have no test of their own; Task 17 checks them manually.

```ts
import { serviceRole } from "./access";

const BUCKET = "fuel-attachments";
const ALLOWED = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"],
]);

/** Uploads a receipt document or issue photo; returns the storage path. */
export async function uploadFuelAttachment(kind: "receipts" | "issues", file: File): Promise<string> {
  const extension = ALLOWED.get(file.type);
  if (!extension) throw new Error("รองรับเฉพาะไฟล์ JPG, PNG, WEBP หรือ PDF");
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) throw new Error("ไฟล์ต้องมีขนาดไม่เกิน 10 MB");

  const path = `${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${extension}`;
  const { error } = await serviceRole().storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

/** One-hour signed URL. Callers must check permission for the owning record first. */
export async function signFuelAttachment(path: string): Promise<string> {
  const { data, error } = await serviceRole().storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถเปิดไฟล์ได้");
  return data.signedUrl;
}
```

- [ ] **Step 6: Run the tests again.** Run `npx vitest run tests/integration/fuel-reports.test.ts`. Expected: PASS. Then run the whole suite with `npm test`. Expected: all PASS.

- [ ] **Step 7: Commit.**

```bash
git add lib/fuel/reports.ts lib/fuel/audit.ts lib/fuel/attachments.ts tests/integration/fuel-reports.test.ts
git commit -m "feat(fuel): add ledger, monthly report, audit log and attachments

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Server actions and shared UI plumbing

**Files:**
- Create: `app/admin/fuel/actions.ts`, `app/admin/fuel/form-options.ts`, `app/admin/fuel/form-options-context.tsx`, `app/admin/fuel/format.ts`, `app/admin/fuel/fuel-nav.tsx`

- [ ] **Step 1: Read `node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md`.** Confirm that `revalidatePath` and `"use server"` still behave as `app/admin/vehicles/actions.ts` uses them.

- [ ] **Step 2: Write `app/admin/fuel/format.ts`.**

```ts
import { isoToBangkokLocal } from "@/lib/attendance-admin";

const litresFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTimeFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const fmtLitres = (value: number) => litresFormat.format(value);
export const fmtBaht = (value: number) => litresFormat.format(value);
export const fmtDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));
export const toLocalInput = (iso: string) => isoToBangkokLocal(iso);
export const nowLocalInput = () => isoToBangkokLocal(new Date().toISOString());
```

- [ ] **Step 3: Write `app/admin/fuel/form-options.ts`.** Server-only loader used by every page that shows the modals.

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { listDepots } from "@/lib/fuel/depots";
import { listIssueFormOptions, type EmployeeOption, type VehicleOption } from "@/lib/fuel/issues";

export interface DepotOption {
  id: string;
  name: string;
  fuelTypeName: string;
  balanceLitres: number;
  capacityLitres: number;
}

export interface FuelFormOptions {
  depots: DepotOption[];
  vehicles: VehicleOption[];
  employees: EmployeeOption[];
}

/** Best-effort: each list degrades to empty when the caller lacks its permission. */
export async function loadFuelFormOptions(supabase: SupabaseClient): Promise<FuelFormOptions> {
  const [depots, issueOptions] = await Promise.all([
    listDepots(supabase).catch(() => []),
    listIssueFormOptions(supabase).catch(() => ({ vehicles: [], employees: [] })),
  ]);
  return {
    depots: depots.map((d) => ({
      id: d.id,
      name: d.name,
      fuelTypeName: d.fuelTypeName,
      balanceLitres: d.balanceLitres,
      capacityLitres: d.capacityLitres,
    })),
    ...issueOptions,
  };
}
```

- [ ] **Step 4: Write `app/admin/fuel/form-options-context.tsx`.**

```tsx
"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FuelFormOptions } from "./form-options";

export interface FuelPermissions {
  receiptCreate: boolean;
  receiptUpdate: boolean;
  receiptDelete: boolean;
  issueCreate: boolean;
  issueUpdate: boolean;
  issueDelete: boolean;
}

const Context = createContext<{ options: FuelFormOptions; can: FuelPermissions } | null>(null);

export function FuelFormProvider({
  options,
  can,
  children,
}: {
  options: FuelFormOptions;
  can: FuelPermissions;
  children: ReactNode;
}) {
  return <Context.Provider value={{ options, can }}>{children}</Context.Provider>;
}

export function useFuelForm() {
  const value = useContext(Context);
  if (!value) throw new Error("useFuelForm must be used inside FuelFormProvider");
  return value;
}
```

- [ ] **Step 5: Write `app/admin/fuel/actions.ts`.**

```ts
"use server";

import { revalidatePath } from "next/cache";
import { bangkokLocalToIso } from "@/lib/attendance-admin";
import { uploadFuelAttachment } from "@/lib/fuel/attachments";
import { deleteDepot, saveDepot, setDepotActive } from "@/lib/fuel/depots";
import { deleteFuelType, saveFuelType } from "@/lib/fuel/fuel-types";
import { deleteIssue, getIssue, getLastOdometer, saveIssue, type FuelIssue } from "@/lib/fuel/issues";
import { deleteReceipt, findReceiptsByDocumentNo, getReceipt, saveReceipt, type FuelReceipt } from "@/lib/fuel/receipts";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Thin wrappers around lib/fuel/*, same precedent as app/admin/vehicles/actions.ts. */
export interface FuelActionState {
  error?: string;
  notice?: string;
}

const str = (formData: FormData, key: string) => formData.get(key)?.toString().trim() || null;
const num = (formData: FormData, key: string) => {
  const raw = str(formData, key);
  return raw === null ? NaN : Number(raw.replace(/,/g, ""));
};
const optionalNum = (formData: FormData, key: string) => (str(formData, key) === null ? null : num(formData, key));

function file(formData: FormData, key: string): File | null {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}

function fail(err: unknown, fallback: string): FuelActionState {
  return { error: err instanceof Error ? err.message : fallback };
}

function done(notice: string): FuelActionState {
  revalidatePath("/admin/fuel", "layout");
  return { notice };
}

export async function saveReceiptAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    const upload = file(formData, "attachment");
    const attachmentPath = upload ? await uploadFuelAttachment("receipts", upload) : str(formData, "existingAttachmentPath");
    await saveReceipt(supabase, {
      id,
      depotId: str(formData, "depotId") ?? "",
      receivedAt: bangkokLocalToIso(str(formData, "receivedAt") ?? ""),
      litres: num(formData, "litres"),
      unitPrice: num(formData, "unitPrice"),
      supplierName: str(formData, "supplierName"),
      documentNo: str(formData, "documentNo"),
      attachmentPath,
      note: str(formData, "note"),
    });
    return done(id ? "แก้ไขรายการรับน้ำมันแล้ว" : "บันทึกรับน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกรายการรับน้ำมันได้");
  }
}

export async function saveIssueAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    const upload = file(formData, "photo");
    const photoPath = upload ? await uploadFuelAttachment("issues", upload) : str(formData, "existingPhotoPath");
    await saveIssue(supabase, {
      id,
      depotId: str(formData, "depotId") ?? "",
      vehicleId: str(formData, "vehicleId") ?? "",
      employeeId: str(formData, "employeeId") ?? "",
      issuedAt: bangkokLocalToIso(str(formData, "issuedAt") ?? ""),
      litres: num(formData, "litres"),
      odometer: optionalNum(formData, "odometer"),
      photoPath,
      note: str(formData, "note"),
    });
    return done(id ? "แก้ไขรายการจ่ายน้ำมันแล้ว" : "บันทึกจ่ายน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกรายการจ่ายน้ำมันได้");
  }
}

export async function deleteRecordAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id") ?? "";
  try {
    if (str(formData, "kind") === "receipt") await deleteReceipt(supabase, id);
    else await deleteIssue(supabase, id);
    return done("ลบรายการแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบรายการได้");
  }
}

export async function loadRecordAction(
  kind: "receipt" | "issue",
  id: string
): Promise<{ receipt?: FuelReceipt; issue?: FuelIssue; error?: string }> {
  const supabase = await createServerActionSupabaseClient();
  try {
    if (kind === "receipt") {
      const receipt = await getReceipt(supabase, id);
      return receipt ? { receipt } : { error: "ไม่พบรายการนี้" };
    }
    const issue = await getIssue(supabase, id);
    return issue ? { issue } : { error: "ไม่พบรายการนี้" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถโหลดรายการได้" };
  }
}

/** Returns a warning string when other receipts share this document number. */
export async function checkDocumentNoAction(documentNo: string, excludeId: string | null): Promise<string | null> {
  const supabase = await createServerActionSupabaseClient();
  try {
    const matches = await findReceiptsByDocumentNo(supabase, documentNo, excludeId);
    if (matches.length === 0) return null;
    return `เลขที่เอกสารนี้ถูกใช้แล้ว ${matches.length} รายการ (${matches.map((m) => m.depotName).join(", ")}) — ยังบันทึกได้`;
  } catch {
    return null;
  }
}

export async function lastOdometerAction(vehicleId: string, excludeId: string | null): Promise<number | null> {
  const supabase = await createServerActionSupabaseClient();
  try {
    return await getLastOdometer(supabase, vehicleId, excludeId);
  } catch {
    return null;
  }
}

export async function saveDepotAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    await saveDepot(supabase, {
      id,
      name: str(formData, "name") ?? "",
      fuelTypeId: str(formData, "fuelTypeId") ?? "",
      capacityLitres: num(formData, "capacityLitres"),
      lowStockLitres: num(formData, "lowStockLitres"),
      openingBalanceLitres: num(formData, "openingBalanceLitres"),
      isActive: formData.get("isActive") !== "false",
    });
    return done(id ? "แก้ไขคลังแล้ว" : "สร้างคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกคลังได้");
  }
}

export async function setDepotActiveAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const active = formData.get("isActive") === "true";
  try {
    await setDepotActive(supabase, str(formData, "id") ?? "", active);
    return done(active ? "เปิดใช้งานคลังแล้ว" : "ปิดใช้งานคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถเปลี่ยนสถานะคลังได้");
  }
}

export async function deleteDepotAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteDepot(supabase, str(formData, "id") ?? "");
    return done("ลบคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบคลังได้");
  }
}

export async function saveFuelTypeAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    await saveFuelType(supabase, {
      id,
      name: str(formData, "name") ?? "",
      isActive: formData.get("isActive") !== "false",
    });
    return done(id ? "แก้ไขชนิดน้ำมันแล้ว" : "เพิ่มชนิดน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกชนิดน้ำมันได้");
  }
}

export async function deleteFuelTypeAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteFuelType(supabase, str(formData, "id") ?? "");
    return done("ลบชนิดน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบชนิดน้ำมันได้");
  }
}
```

- [ ] **Step 6: Write `app/admin/fuel/fuel-nav.tsx`.**

```tsx
import Link from "next/link";
import { cn } from "cn";

const TABS = [
  { href: "/admin/fuel", label: "ภาพรวม" },
  { href: "/admin/fuel/vehicles", label: "ประวัติรายคัน" },
  { href: "/admin/fuel/reports", label: "รายงานรายเดือน" },
  { href: "/admin/fuel/settings", label: "ตั้งค่า" },
  { href: "/admin/fuel/audit", label: "ประวัติการแก้ไข" },
] as const;

export function FuelNav({ active }: { active: (typeof TABS)[number]["href"] }) {
  return (
    <nav className="flex flex-wrap gap-2 border-b pb-3">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm",
            tab.href === active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
```

- [ ] **Step 7: Typecheck and lint.** Run `npx tsc --noEmit && npx eslint app/admin/fuel lib/fuel`. Expected: no errors.

- [ ] **Step 8: Commit.**

```bash
git add app/admin/fuel/actions.ts app/admin/fuel/form-options.ts app/admin/fuel/form-options-context.tsx app/admin/fuel/format.ts app/admin/fuel/fuel-nav.tsx
git commit -m "feat(fuel): add server actions and shared admin plumbing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Receipt and issue modals, record buttons

**Files:**
- Create: `app/admin/fuel/receipt-dialog.tsx`, `app/admin/fuel/issue-dialog.tsx`, `app/admin/fuel/record-buttons.tsx`

- [ ] **Step 1: Write `app/admin/fuel/receipt-dialog.tsx`.**

```tsx
"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelReceipt } from "@/lib/fuel/receipts";
import { checkDocumentNoAction, saveReceiptAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { fmtBaht, fmtLitres, nowLocalInput, toLocalInput } from "./format";

export function ReceiptDialog({
  open,
  onOpenChange,
  receipt,
  defaultDepotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt?: FuelReceipt;
  defaultDepotId?: string;
}) {
  const { options } = useFuelForm();
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveReceiptAction, {});
  const [litres, setLitres] = useState(receipt ? String(receipt.litres) : "");
  const [unitPrice, setUnitPrice] = useState(receipt ? String(receipt.unitPrice) : "");
  const [docWarning, setDocWarning] = useState<string | null>(null);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => onOpenChange(false));
    }
  }, [state, onOpenChange]);

  const total = Number(litres) * Number(unitPrice);
  const depots = options.depots;
  const editingInactiveDepot = receipt && !depots.some((d) => d.id === receipt.depotId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{receipt ? "แก้ไขรายการรับน้ำมัน" : "รับน้ำมันเข้าคลัง"}</DialogTitle>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          {receipt && <input type="hidden" name="id" value={receipt.id} />}
          {receipt?.attachmentPath && (
            <input type="hidden" name="existingAttachmentPath" value={receipt.attachmentPath} />
          )}

          <div className="flex flex-col gap-1">
            <Label htmlFor="depotId">คลัง</Label>
            <NativeSelect id="depotId" name="depotId" required defaultValue={receipt?.depotId ?? defaultDepotId ?? ""}>
              <NativeSelectOption value="" disabled>
                เลือกคลัง
              </NativeSelectOption>
              {editingInactiveDepot && (
                <NativeSelectOption value={receipt.depotId}>คลังที่ปิดใช้งาน (เดิม)</NativeSelectOption>
              )}
              {depots.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name} · {d.fuelTypeName} · คงเหลือ {fmtLitres(d.balanceLitres)} / ว่าง{" "}
                  {fmtLitres(d.capacityLitres - d.balanceLitres)} ลิตร
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="receivedAt">วันเวลาที่รับ</Label>
            <Input
              id="receivedAt"
              name="receivedAt"
              type="datetime-local"
              required
              defaultValue={receipt ? toLocalInput(receipt.receivedAt) : nowLocalInput()}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="litres">จำนวน (ลิตร)</Label>
              <Input id="litres" name="litres" inputMode="decimal" required value={litres} onChange={(e) => setLitres(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="unitPrice">ราคาต่อลิตร (บาท)</Label>
              <Input id="unitPrice" name="unitPrice" inputMode="decimal" required value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            ยอดรวม: <span className="font-medium text-foreground">{Number.isFinite(total) ? fmtBaht(Math.round(total * 100) / 100) : "-"}</span> บาท
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="supplierName">ผู้ขาย (ไม่บังคับ)</Label>
              <Input id="supplierName" name="supplierName" defaultValue={receipt?.supplierName ?? ""} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="documentNo">เลขที่เอกสาร (ไม่บังคับ)</Label>
              <Input
                id="documentNo"
                name="documentNo"
                defaultValue={receipt?.documentNo ?? ""}
                onBlur={async (e) => setDocWarning(await checkDocumentNoAction(e.target.value, receipt?.id ?? null))}
              />
            </div>
          </div>
          {docWarning && <p className="text-sm text-amber-600 dark:text-amber-400">{docWarning}</p>}

          <div className="flex flex-col gap-1">
            <Label htmlFor="attachment">
              ไฟล์ใบส่งของ/ใบกำกับภาษี {receipt?.attachmentPath ? "(มีไฟล์แล้ว — เลือกใหม่เพื่อแทนที่)" : "(ไม่บังคับ)"}
            </Label>
            <Input id="attachment" name="attachment" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="note">หมายเหตุ</Label>
            <Input id="note" name="note" defaultValue={receipt?.note ?? ""} />
          </div>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Write `app/admin/fuel/issue-dialog.tsx`.**

```tsx
"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelIssue } from "@/lib/fuel/issues";
import { lastOdometerAction, saveIssueAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { fmtLitres, nowLocalInput, toLocalInput } from "./format";

export function IssueDialog({
  open,
  onOpenChange,
  issue,
  defaultDepotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issue?: FuelIssue;
  defaultDepotId?: string;
}) {
  const { options } = useFuelForm();
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveIssueAction, {});
  const [vehicleId, setVehicleId] = useState(issue?.vehicleId ?? "");
  const [employeeId, setEmployeeId] = useState(issue?.employeeId ?? "");
  const [lastOdometer, setLastOdometer] = useState<number | null>(null);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => onOpenChange(false));
    }
  }, [state, onOpenChange]);

  useEffect(() => {
    if (!vehicleId) return;
    let cancelled = false;
    lastOdometerAction(vehicleId, issue?.id ?? null).then((value) => {
      if (!cancelled) setLastOdometer(value);
    });
    return () => {
      cancelled = true;
    };
  }, [vehicleId, issue?.id]);

  function chooseVehicle(id: string) {
    setVehicleId(id);
    const assignee = options.vehicles.find((v) => v.id === id)?.assignedEmployeeId;
    if (assignee) setEmployeeId(assignee);
  }

  const editingInactiveDepot = issue && !options.depots.some((d) => d.id === issue.depotId);
  const editingRetiredVehicle = issue && !options.vehicles.some((v) => v.id === issue.vehicleId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{issue ? "แก้ไขรายการจ่ายน้ำมัน" : "จ่ายน้ำมันเข้ารถ"}</DialogTitle>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          {issue && <input type="hidden" name="id" value={issue.id} />}
          {issue?.photoPath && <input type="hidden" name="existingPhotoPath" value={issue.photoPath} />}

          <div className="flex flex-col gap-1">
            <Label htmlFor="depotId">คลัง</Label>
            <NativeSelect id="depotId" name="depotId" required defaultValue={issue?.depotId ?? defaultDepotId ?? ""}>
              <NativeSelectOption value="" disabled>
                เลือกคลัง
              </NativeSelectOption>
              {editingInactiveDepot && <NativeSelectOption value={issue.depotId}>คลังที่ปิดใช้งาน (เดิม)</NativeSelectOption>}
              {options.depots.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name} · {d.fuelTypeName} · คงเหลือ {fmtLitres(d.balanceLitres)} ลิตร
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="vehicleId">รถ</Label>
              <NativeSelect id="vehicleId" name="vehicleId" required value={vehicleId} onChange={(e) => chooseVehicle(e.target.value)}>
                <NativeSelectOption value="" disabled>
                  เลือกรถ
                </NativeSelectOption>
                {editingRetiredVehicle && <NativeSelectOption value={issue.vehicleId}>รถที่ปลดระวาง (เดิม)</NativeSelectOption>}
                {options.vehicles.map((v) => (
                  <NativeSelectOption key={v.id} value={v.id}>
                    {v.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="employeeId">ผู้รับน้ำมัน</Label>
              <NativeSelect id="employeeId" name="employeeId" required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <NativeSelectOption value="" disabled>
                  เลือกพนักงาน
                </NativeSelectOption>
                {options.employees.map((p) => (
                  <NativeSelectOption key={p.id} value={p.id}>
                    {p.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="issuedAt">วันเวลาที่เติม</Label>
              <Input
                id="issuedAt"
                name="issuedAt"
                type="datetime-local"
                required
                defaultValue={issue ? toLocalInput(issue.issuedAt) : nowLocalInput()}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="litres">จำนวน (ลิตร)</Label>
              <Input id="litres" name="litres" inputMode="decimal" required defaultValue={issue ? String(issue.litres) : ""} />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="odometer">เลขไมล์ / ชั่วโมงเครื่อง (ไม่บังคับ)</Label>
            <Input id="odometer" name="odometer" inputMode="decimal" defaultValue={issue?.odometer ?? ""} />
            {vehicleId && (
              <p className="text-xs text-muted-foreground">
                ครั้งก่อน: {lastOdometer === null ? "ยังไม่มีข้อมูล" : lastOdometer.toLocaleString("en-US")}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="photo">รูปหลักฐาน {issue?.photoPath ? "(มีรูปแล้ว — เลือกใหม่เพื่อแทนที่)" : "(ไม่บังคับ)"}</Label>
            <Input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="note">หมายเหตุ</Label>
            <Input id="note" name="note" defaultValue={issue?.note ?? ""} />
          </div>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 3: Write `app/admin/fuel/record-buttons.tsx`.**

```tsx
"use client";

import { useActionState, useEffect, useState } from "react";
import { Fuel, PackagePlus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FuelIssue } from "@/lib/fuel/issues";
import type { FuelReceipt } from "@/lib/fuel/receipts";
import { deleteRecordAction, loadRecordAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { IssueDialog } from "./issue-dialog";
import { ReceiptDialog } from "./receipt-dialog";

export function NewRecordButtons({ defaultDepotId }: { defaultDepotId?: string }) {
  const { can } = useFuelForm();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  // Remount the dialog each time it opens so the form starts clean.
  const [key, setKey] = useState(0);

  return (
    <div className="flex flex-wrap gap-2">
      {can.receiptCreate && (
        <Button onClick={() => { setKey((k) => k + 1); setReceiptOpen(true); }}>
          <PackagePlus /> รับน้ำมัน
        </Button>
      )}
      {can.issueCreate && (
        <Button variant="outline" onClick={() => { setKey((k) => k + 1); setIssueOpen(true); }}>
          <Fuel /> จ่ายน้ำมัน
        </Button>
      )}
      {receiptOpen && <ReceiptDialog key={`r${key}`} open onOpenChange={setReceiptOpen} defaultDepotId={defaultDepotId} />}
      {issueOpen && <IssueDialog key={`i${key}`} open onOpenChange={setIssueOpen} defaultDepotId={defaultDepotId} />}
    </div>
  );
}

export function RecordRowActions({ kind, id }: { kind: "receipt" | "issue"; id: string }) {
  const { can } = useFuelForm();
  const canEdit = kind === "receipt" ? can.receiptUpdate : can.issueUpdate;
  const canDelete = kind === "receipt" ? can.receiptDelete : can.issueDelete;
  const [record, setRecord] = useState<{ receipt?: FuelReceipt; issue?: FuelIssue } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<FuelActionState, FormData>(deleteRecordAction, {});

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setConfirming(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

  async function openEdit() {
    const result = await loadRecordAction(kind, id);
    if (result.error) toast.error(result.error);
    else setRecord(result);
  }

  if (!canEdit && !canDelete) return null;

  return (
    <div className="flex justify-end gap-1">
      {canEdit && (
        <Button size="icon-sm" variant="ghost" aria-label="แก้ไข" onClick={openEdit}>
          <Pencil />
        </Button>
      )}
      {canDelete && (
        <Button size="icon-sm" variant="ghost" aria-label="ลบ" onClick={() => setConfirming(true)}>
          <Trash2 />
        </Button>
      )}

      {record?.receipt && <ReceiptDialog open receipt={record.receipt} onOpenChange={(o) => !o && setRecord(null)} />}
      {record?.issue && <IssueDialog open issue={record.issue} onOpenChange={(o) => !o && setRecord(null)} />}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>ลบรายการ{kind === "receipt" ? "รับ" : "จ่าย"}น้ำมัน?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">ยอดคงเหลือของคลังจะถูกคำนวณใหม่ ระบบเก็บประวัติการลบไว้ใน audit log</p>
          <form action={action}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={id} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                ยกเลิก
              </Button>
              <Button type="submit" variant="destructive" disabled={pending}>
                {pending ? "กำลังลบ..." : "ลบ"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
```

- [ ] **Step 4: Check the Button variants and sizes exist.** Run `grep -n "icon-sm\|destructive\|ghost\|outline" components/ui/button.tsx`. If `icon-sm` is missing, use the smallest icon size the file defines. If `destructive` is missing, use `variant="default"`.

- [ ] **Step 5: Typecheck and lint.** Run `npx tsc --noEmit && npx eslint app/admin/fuel`. Expected: no errors.

- [ ] **Step 6: Commit.**

```bash
git add app/admin/fuel/receipt-dialog.tsx app/admin/fuel/issue-dialog.tsx app/admin/fuel/record-buttons.tsx
git commit -m "feat(fuel): add receipt/issue modals and record actions

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Overview page and depot detail page

**Files:**
- Create: `app/admin/fuel/page-context.tsx`, `app/admin/fuel/ledger-table.tsx`, `app/admin/fuel/page.tsx`, `app/admin/fuel/depots/[id]/page.tsx`

- [ ] **Step 1: Write `app/admin/fuel/page-context.tsx`.** It is shared by every fuel page.

```tsx
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import type { FuelPermissions } from "./form-options-context";

/** Loads the caller, their fuel grants and a Supabase client for a fuel page. */
export async function fuelPageContext() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const has = (resource: "fuel_stock" | "fuel_records", action: "create" | "read" | "update" | "delete") =>
    canPerform(profile, resource, action, grants);

  const can: FuelPermissions = {
    receiptCreate: has("fuel_stock", "create"),
    receiptUpdate: has("fuel_stock", "update"),
    receiptDelete: has("fuel_stock", "delete"),
    issueCreate: has("fuel_records", "create"),
    issueUpdate: has("fuel_records", "update"),
    issueDelete: has("fuel_records", "delete"),
  };

  return {
    supabase,
    can,
    stockRead: has("fuel_stock", "read"),
    recordsRead: has("fuel_records", "read"),
  };
}

export function NoAccess({ title, need }: { title: string; need: string }) {
  return (
    <div className="admin-page">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">
        คุณไม่มีสิทธิ์ดูหน้านี้ กรุณาขอสิทธิ์ <code>{need}</code> จากเจ้าของระบบ
      </p>
    </div>
  );
}
```

- [ ] **Step 2: Write `app/admin/fuel/page.tsx`.**

```tsx
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { listDepots, listLedger, type LedgerRow } from "@/lib/fuel/depots";
import { FuelFormProvider } from "./form-options-context";
import { loadFuelFormOptions } from "./form-options";
import { fmtLitres } from "./format";
import { FuelNav } from "./fuel-nav";
import { LedgerTable } from "./ledger-table";
import { fuelPageContext, NoAccess } from "./page-context";
import { NewRecordButtons } from "./record-buttons";

export const metadata = { title: "คลังน้ำมัน" };

export default async function FuelOverviewPage() {
  const { supabase, can, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead && !recordsRead) return <NoAccess title="คลังน้ำมัน" need="fuel_stock:read หรือ fuel_records:read" />;

  const [depots, options] = await Promise.all([listDepots(supabase), loadFuelFormOptions(supabase)]);
  let recent: LedgerRow[] = [];
  if (stockRead) {
    recent = await listLedger(supabase, {
      fromIso: "1970-01-01T00:00:00Z",
      toIso: new Date(Date.now() + 86_400_000).toISOString(),
      limit: 20,
    });
  }

  return (
    <FuelFormProvider options={options} can={can}>
      <div className="admin-page">
        <div className="admin-page-header">
          <div className="flex flex-col gap-2">
            <p className="admin-eyebrow">ทรัพย์สิน</p>
            <h1 className="text-3xl font-semibold tracking-tight">คลังน้ำมัน</h1>
          </div>
          <NewRecordButtons />
        </div>
        <FuelNav active="/admin/fuel" />

        {depots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            ยังไม่มีคลัง — สร้างได้ที่ <Link className="underline" href="/admin/fuel/settings">ตั้งค่า</Link>
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {depots.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/fuel/depots/${d.id}`}>
                  <Card className="transition hover:border-primary">
                    <CardHeader className="flex flex-row items-start justify-between gap-2">
                      <div>
                        <CardTitle>{d.name}</CardTitle>
                        <p className="text-sm text-muted-foreground">{d.fuelTypeName}</p>
                      </div>
                      {d.isLow && <Badge variant="destructive">ใกล้หมด</Badge>}
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      <p className="text-2xl font-semibold tabular-nums">
                        {fmtLitres(d.balanceLitres)}
                        <span className="text-sm font-normal text-muted-foreground"> / {fmtLitres(d.capacityLitres)} ลิตร</span>
                      </p>
                      <Progress value={Math.min(100, (d.balanceLitres / d.capacityLitres) * 100)} />
                    </CardContent>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {stockRead && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">รายการล่าสุด</h2>
            <LedgerTable rows={recent} showDepot showRunning={false} />
          </section>
        )}
      </div>
    </FuelFormProvider>
  );
}
```

- [ ] **Step 2b: Write `app/admin/fuel/ledger-table.tsx`.** It is a server component that renders the client row actions.

```tsx
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LedgerRow } from "@/lib/fuel/depots";
import { fmtDateTime, fmtLitres } from "./format";
import { RecordRowActions } from "./record-buttons";

export function LedgerTable({
  rows,
  showDepot,
  showRunning,
}: {
  rows: LedgerRow[];
  showDepot: boolean;
  showRunning: boolean;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">ยังไม่มีรายการ</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>วันเวลา</TableHead>
          <TableHead>ประเภท</TableHead>
          {showDepot && <TableHead>คลัง</TableHead>}
          <TableHead>รายละเอียด</TableHead>
          <TableHead className="text-right">ลิตร</TableHead>
          {showRunning && <TableHead className="text-right">คงเหลือ</TableHead>}
          <TableHead>ผู้บันทึก</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={`${r.kind}-${r.id}`}>
            <TableCell className="whitespace-nowrap">{fmtDateTime(r.occurredAt)}</TableCell>
            <TableCell>
              <Badge variant={r.kind === "receipt" ? "secondary" : "outline"}>{r.kind === "receipt" ? "รับ" : "จ่าย"}</Badge>
            </TableCell>
            {showDepot && <TableCell>{r.depotName}</TableCell>}
            <TableCell>
              {r.label || "-"}
              {r.hasFile && (
                <a className="ml-2 text-xs underline" href={`/admin/fuel/attachment/${r.kind}/${r.id}`} target="_blank">
                  ไฟล์
                </a>
              )}
            </TableCell>
            <TableCell className={`text-right tabular-nums ${r.deltaLitres < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
              {r.deltaLitres > 0 ? "+" : ""}
              {fmtLitres(r.deltaLitres)}
            </TableCell>
            {showRunning && <TableCell className="text-right tabular-nums">{fmtLitres(r.runningBalance)}</TableCell>}
            <TableCell>{r.recordedBy ?? "-"}</TableCell>
            <TableCell>
              <RecordRowActions kind={r.kind} id={r.id} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
```

- [ ] **Step 3: Write `app/admin/fuel/depots/[id]/page.tsx`.**

```tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDepot, listLedger } from "@/lib/fuel/depots";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { bangkokDate } from "@/lib/attendance-geo";
import { FuelFormProvider } from "../../form-options-context";
import { loadFuelFormOptions } from "../../form-options";
import { fmtLitres } from "../../format";
import { FuelNav } from "../../fuel-nav";
import { LedgerTable } from "../../ledger-table";
import { fuelPageContext, NoAccess } from "../../page-context";
import { NewRecordButtons } from "../../record-buttons";

export const metadata = { title: "รายละเอียดคลัง" };

export default async function DepotPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, can, stockRead } = await fuelPageContext();
  if (!stockRead) return <NoAccess title="รายละเอียดคลัง" need="fuel_stock:read" />;

  const { id } = await params;
  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;

  const depot = await getDepot(supabase, id);
  if (!depot) notFound();

  const [rows, options] = await Promise.all([
    listLedger(supabase, { depotId: id, ...bangkokDayRange(from, to) }),
    loadFuelFormOptions(supabase),
  ]);

  const exportHref = `/admin/fuel/export?kind=ledger&depot=${id}&from=${from}&to=${to}`;

  return (
    <FuelFormProvider options={options} can={can}>
      <div className="admin-page">
        <div className="admin-page-header">
          <div className="flex flex-col gap-2">
            <p className="admin-eyebrow">
              <Link href="/admin/fuel" className="underline">คลังน้ำมัน</Link> / {depot.fuelTypeName}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">
              {depot.name} {!depot.isActive && <span className="text-base text-muted-foreground">(ปิดใช้งาน)</span>}
            </h1>
          </div>
          {depot.isActive && <NewRecordButtons defaultDepotId={depot.id} />}
        </div>
        <FuelNav active="/admin/fuel" />

        <dl className="grid gap-3 sm:grid-cols-4">
          {[
            ["ยอดยกมา", depot.openingBalanceLitres],
            ["รับรวม", depot.receivedLitres],
            ["จ่ายรวม", depot.issuedLitres],
            ["คงเหลือ", depot.balanceLitres],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-lg border p-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{fmtLitres(value as number)} ลิตร</dd>
            </div>
          ))}
        </dl>

        <form className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="from">ตั้งแต่</Label>
            <Input id="from" name="from" type="date" defaultValue={from} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="to">ถึง</Label>
            <Input id="to" name="to" type="date" defaultValue={to} />
          </div>
          <Button type="submit" variant="outline">กรอง</Button>
          <a href={exportHref} className="text-sm underline">ส่งออก CSV</a>
        </form>

        <LedgerTable rows={rows} showDepot={false} showRunning />
      </div>
    </FuelFormProvider>
  );
}
```

- [ ] **Step 4: Typecheck, lint and run.** Run `npx tsc --noEmit && npx eslint app/admin/fuel`. Then start the app (`npm run dev`), sign in as the Owner, and open `/admin/fuel`. Expected: the page loads, and the empty state links to settings. The CSV and attachment links 404 until Task 15.

- [ ] **Step 5: Commit.**

```bash
git add app/admin/fuel/page-context.tsx app/admin/fuel/page.tsx app/admin/fuel/ledger-table.tsx "app/admin/fuel/depots/[id]/page.tsx"
git commit -m "feat(fuel): add fuel overview and depot detail pages

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Settings page (depots and fuel types)

**Files:**
- Create: `app/admin/fuel/settings/page.tsx`, `app/admin/fuel/settings/depot-dialog.tsx`, `app/admin/fuel/settings/settings-forms.tsx`

- [ ] **Step 1: Write `app/admin/fuel/settings/depot-dialog.tsx`.**

```tsx
"use client";

import { useActionState, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelDepot } from "@/lib/fuel/depots";
import type { FuelType } from "@/lib/fuel/fuel-types";
import { saveDepotAction, type FuelActionState } from "../actions";

export function DepotDialog({ depot, fuelTypes }: { depot?: FuelDepot; fuelTypes: FuelType[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveDepotAction, {});

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    }
  }, [state]);

  const typeChoices = depot && !fuelTypes.some((t) => t.id === depot.fuelTypeId)
    ? [{ id: depot.fuelTypeId, name: depot.fuelTypeName, isActive: false }, ...fuelTypes]
    : fuelTypes;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          depot ? (
            <Button size="sm" variant="outline"><Pencil /> แก้ไข</Button>
          ) : (
            <Button><Plus /> สร้างคลัง</Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{depot ? `แก้ไขคลัง ${depot.name}` : "สร้างคลังใหม่"}</DialogTitle>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          {depot && <input type="hidden" name="id" value={depot.id} />}
          <input type="hidden" name="isActive" value={String(depot?.isActive ?? true)} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="name">ชื่อคลัง</Label>
            <Input id="name" name="name" required defaultValue={depot?.name} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="fuelTypeId">ชนิดน้ำมัน</Label>
            <NativeSelect id="fuelTypeId" name="fuelTypeId" required defaultValue={depot?.fuelTypeId ?? ""}>
              <NativeSelectOption value="" disabled>เลือกชนิดน้ำมัน</NativeSelectOption>
              {typeChoices.map((t) => (
                <NativeSelectOption key={t.id} value={t.id}>{t.name}</NativeSelectOption>
              ))}
            </NativeSelect>
            {depot && depot.receivedLitres + depot.issuedLitres > 0 && (
              <p className="text-xs text-muted-foreground">คลังนี้มีรายการแล้ว จึงเปลี่ยนชนิดน้ำมันไม่ได้</p>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="capacityLitres">ความจุ (ลิตร)</Label>
              <Input id="capacityLitres" name="capacityLitres" inputMode="decimal" required defaultValue={depot?.capacityLitres} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="lowStockLitres">เตือนเมื่อต่ำกว่า</Label>
              <Input id="lowStockLitres" name="lowStockLitres" inputMode="decimal" required defaultValue={depot?.lowStockLitres ?? 0} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="openingBalanceLitres">ยอดยกมา</Label>
              <Input id="openingBalanceLitres" name="openingBalanceLitres" inputMode="decimal" required defaultValue={depot?.openingBalanceLitres ?? 0} />
            </div>
          </div>
          {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 2: Write `app/admin/fuel/settings/settings-forms.tsx`.** It holds the small action forms: activate/deactivate, delete, and the fuel type rows.

```tsx
"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FuelType } from "@/lib/fuel/fuel-types";
import {
  deleteDepotAction,
  deleteFuelTypeAction,
  saveFuelTypeAction,
  setDepotActiveAction,
  type FuelActionState,
} from "../actions";

function useToastState(action: (prev: FuelActionState, formData: FormData) => Promise<FuelActionState>) {
  const [state, run, pending] = useActionState<FuelActionState, FormData>(action, {});
  useEffect(() => {
    if (state.notice) toast.success(state.notice);
    else if (state.error) toast.error(state.error);
  }, [state]);
  return [run, pending] as const;
}

export function DepotActiveToggle({ id, isActive }: { id: string; isActive: boolean }) {
  const [run, pending] = useToastState(setDepotActiveAction);
  return (
    <form action={run}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="isActive" value={String(!isActive)} />
      <Button size="sm" variant="outline" disabled={pending}>{isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</Button>
    </form>
  );
}

export function DepotDeleteButton({ id }: { id: string }) {
  const [run, pending] = useToastState(deleteDepotAction);
  return (
    <form action={run} onSubmit={(e) => { if (!window.confirm("ลบคลังนี้? (ลบได้เฉพาะคลังที่ยังไม่มีรายการ)")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <Button size="sm" variant="ghost" disabled={pending}>ลบ</Button>
    </form>
  );
}

export function FuelTypeRow({ fuelType, canUpdate, canDelete }: { fuelType: FuelType; canUpdate: boolean; canDelete: boolean }) {
  const [save, saving] = useToastState(saveFuelTypeAction);
  const [remove, removing] = useToastState(deleteFuelTypeAction);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <form action={save} className="flex flex-1 items-center gap-2">
        <input type="hidden" name="id" value={fuelType.id} />
        <Input name="name" defaultValue={fuelType.name} disabled={!canUpdate} className="max-w-xs" />
        <select name="isActive" defaultValue={String(fuelType.isActive)} disabled={!canUpdate} className="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="true">ใช้งาน</option>
          <option value="false">ปิดใช้งาน</option>
        </select>
        {canUpdate && <Button size="sm" variant="outline" disabled={saving}>บันทึก</Button>}
      </form>
      {canDelete && (
        <form action={remove}>
          <input type="hidden" name="id" value={fuelType.id} />
          <Button size="sm" variant="ghost" disabled={removing}>ลบ</Button>
        </form>
      )}
    </li>
  );
}

export function NewFuelTypeForm() {
  const [save, saving] = useToastState(saveFuelTypeAction);
  return (
    <form action={save} className="flex items-center gap-2">
      <Input name="name" placeholder="เช่น แก๊สโซฮอล์ 95" required className="max-w-xs" />
      <Button size="sm" disabled={saving}>เพิ่ม</Button>
    </form>
  );
}
```

- [ ] **Step 3: Write `app/admin/fuel/settings/page.tsx`.**

```tsx
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listDepots } from "@/lib/fuel/depots";
import { listFuelTypes } from "@/lib/fuel/fuel-types";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { getCurrentProfile } from "@/lib/auth";
import { fmtLitres } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";
import { DepotDialog } from "./depot-dialog";
import { DepotActiveToggle, DepotDeleteButton, FuelTypeRow, NewFuelTypeForm } from "./settings-forms";

export const metadata = { title: "ตั้งค่าคลังน้ำมัน" };

export default async function FuelSettingsPage() {
  const { supabase, stockRead } = await fuelPageContext();
  if (!stockRead) return <NoAccess title="ตั้งค่าคลังน้ำมัน" need="fuel_stock:read" />;

  const profile = await getCurrentProfile(supabase);
  const grants = profile?.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "fuel_stock", "create", grants);
  const canUpdate = canPerform(profile, "fuel_stock", "update", grants);
  const canDelete = canPerform(profile, "fuel_stock", "delete", grants);

  const [depots, allTypes] = await Promise.all([
    listDepots(supabase, { includeInactive: true }),
    listFuelTypes(supabase, { includeInactive: true }),
  ]);
  const activeTypes = allTypes.filter((t) => t.isActive);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ตั้งค่า</h1>
        </div>
        {canCreate && <DepotDialog fuelTypes={activeTypes} />}
      </div>
      <FuelNav active="/admin/fuel/settings" />

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">คลัง</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ชื่อ</TableHead>
              <TableHead>ชนิด</TableHead>
              <TableHead className="text-right">ความจุ</TableHead>
              <TableHead className="text-right">จุดเตือน</TableHead>
              <TableHead className="text-right">ยอดยกมา</TableHead>
              <TableHead className="text-right">คงเหลือ</TableHead>
              <TableHead>สถานะ</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {depots.map((d) => (
              <TableRow key={d.id}>
                <TableCell>{d.name}</TableCell>
                <TableCell>{d.fuelTypeName}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtLitres(d.capacityLitres)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtLitres(d.lowStockLitres)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtLitres(d.openingBalanceLitres)}</TableCell>
                <TableCell className="text-right tabular-nums">{fmtLitres(d.balanceLitres)}</TableCell>
                <TableCell>{d.isActive ? <Badge variant="secondary">ใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    {canUpdate && <DepotDialog depot={d} fuelTypes={activeTypes} />}
                    {canUpdate && <DepotActiveToggle id={d.id} isActive={d.isActive} />}
                    {canDelete && d.receivedLitres + d.issuedLitres === 0 && <DepotDeleteButton id={d.id} />}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">ชนิดน้ำมัน</h2>
        <ul className="flex flex-col gap-2">
          {allTypes.map((t) => (
            <FuelTypeRow key={t.id} fuelType={t} canUpdate={canUpdate} canDelete={canDelete} />
          ))}
        </ul>
        {canCreate && <NewFuelTypeForm />}
      </section>
    </div>
  );
}
```
The delete button relies on `receivedLitres + issuedLitres === 0` as its "no records" hint. The DB is the real guard (`FUEL_DEPOT_HAS_RECORDS`).

- [ ] **Step 4: Typecheck and lint.** Run `npx tsc --noEmit && npx eslint app/admin/fuel`.

- [ ] **Step 5: Test manually in the browser as the Owner.**
  - Create a fuel type `แก๊สโซฮอล์ 95`.
  - Create a depot `คลังหลัก` with type ดีเซล, capacity 10000, warning 1000 and opening balance 500.
  - Go to `/admin/fuel`. The card should show 500.00 / 10,000.00 with the "ใกล้หมด" badge.

- [ ] **Step 6: Commit.**

```bash
git add app/admin/fuel/settings
git commit -m "feat(fuel): add depot and fuel type settings page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Vehicle history, monthly report and audit pages

**Files:**
- Create: `app/admin/fuel/vehicles/page.tsx`, `app/admin/fuel/reports/page.tsx`, `app/admin/fuel/audit/page.tsx`

- [ ] **Step 1: Write `app/admin/fuel/vehicles/page.tsx`.**

```tsx
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { listIssueFormOptions, listVehicleHistory } from "@/lib/fuel/issues";
import { fmtDateTime, fmtLitres } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "ประวัติการเติมรายคัน" };

export default async function VehicleHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, recordsRead } = await fuelPageContext();
  if (!recordsRead) return <NoAccess title="ประวัติการเติมรายคัน" need="fuel_records:read" />;

  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;
  const vehicleId = typeof sp.vehicle === "string" ? sp.vehicle : "";

  const { vehicles } = await listIssueFormOptions(supabase);
  const rows = vehicleId ? await listVehicleHistory(supabase, vehicleId, bangkokDayRange(from, to)) : [];
  const totalLitres = rows.reduce((sum, r) => sum + r.litres, 0);
  const totalDistance = rows.reduce((sum, r) => sum + (r.distance ?? 0), 0);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ประวัติการเติมรายคัน</h1>
        </div>
      </div>
      <FuelNav active="/admin/fuel/vehicles" />

      <form className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="vehicle">รถ</Label>
          <NativeSelect id="vehicle" name="vehicle" defaultValue={vehicleId}>
            <NativeSelectOption value="">เลือกรถ</NativeSelectOption>
            {vehicles.map((v) => (
              <NativeSelectOption key={v.id} value={v.id}>{v.label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="from">ตั้งแต่</Label>
          <Input id="from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="to">ถึง</Label>
          <Input id="to" name="to" type="date" defaultValue={to} />
        </div>
        <Button type="submit" variant="outline">ดูประวัติ</Button>
      </form>

      {vehicleId && (
        <>
          <p className="text-sm text-muted-foreground">
            รวม {fmtLitres(totalLitres)} ลิตร · ระยะทางที่คำนวณได้ {totalDistance.toLocaleString("en-US")}
            {totalDistance > 0 && totalLitres > 0 && <> · เฉลี่ย {fmtLitres(totalDistance / totalLitres)} ต่อลิตร</>}
          </p>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">ไม่มีรายการในช่วงนี้</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>วันเวลา</TableHead>
                  <TableHead>คลัง</TableHead>
                  <TableHead>ผู้รับ</TableHead>
                  <TableHead className="text-right">ลิตร</TableHead>
                  <TableHead className="text-right">เลขไมล์</TableHead>
                  <TableHead className="text-right">ระยะ</TableHead>
                  <TableHead className="text-right">ต่อลิตร</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{fmtDateTime(r.issuedAt)}</TableCell>
                    <TableCell>{r.depotName}</TableCell>
                    <TableCell>{r.employeeName}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmtLitres(r.litres)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.odometer?.toLocaleString("en-US") ?? "-"}
                      {r.odometerWentBackwards && <Badge variant="destructive" className="ml-2">เลขไมล์ถอยหลัง</Badge>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.distance?.toLocaleString("en-US") ?? "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.perLitre === null ? "-" : fmtLitres(r.perLitre)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write `app/admin/fuel/reports/page.tsx`.**

```tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { isMonth } from "@/lib/fuel/dates";
import { monthlySummary } from "@/lib/fuel/reports";
import { fmtBaht, fmtLitres } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "รายงานน้ำมันรายเดือน" };

export default async function FuelReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead || !recordsRead) {
    return <NoAccess title="รายงานน้ำมันรายเดือน" need="fuel_stock:read และ fuel_records:read" />;
  }

  const sp = await searchParams;
  const month = typeof sp.month === "string" && isMonth(sp.month) ? sp.month : bangkokDate(new Date()).slice(0, 7);
  const rows = await monthlySummary(supabase, month);
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + pick(r), 0);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">รายงานรายเดือน</h1>
        </div>
      </div>
      <FuelNav active="/admin/fuel/reports" />

      <form className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="month">เดือน</Label>
          <Input id="month" name="month" type="month" defaultValue={month} />
        </div>
        <Button type="submit" variant="outline">ดูรายงาน</Button>
        <a className="text-sm underline" href={`/admin/fuel/export?kind=monthly&month=${month}`}>ส่งออก CSV</a>
      </form>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>คลัง</TableHead>
            <TableHead>ชนิด</TableHead>
            <TableHead className="text-right">รับเข้า (ลิตร)</TableHead>
            <TableHead className="text-right">รับเข้า (บาท)</TableHead>
            <TableHead className="text-right">จ่ายออก (ลิตร)</TableHead>
            <TableHead className="text-right">คงเหลือปลายเดือน</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.depotId}>
              <TableCell>{r.depotName}{!r.isActive && " (ปิดใช้งาน)"}</TableCell>
              <TableCell>{r.fuelTypeName}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.receivedLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtBaht(r.receivedAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.issuedLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.closingBalance)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={2}>รวม</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.receivedLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtBaht(sum((r) => r.receivedAmount))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.issuedLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.closingBalance))}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
```

- [ ] **Step 3: Write `app/admin/fuel/audit/page.tsx`.**

```tsx
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { AUDIT_TABLE_LABELS, AUDIT_TABLES, listAuditLog, type AuditTable } from "@/lib/fuel/audit";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { fmtDateTime } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "ประวัติการแก้ไขคลังน้ำมัน" };

const ACTION_LABELS = { insert: "สร้าง", update: "แก้ไข", delete: "ลบ" } as const;

const show = (value: unknown) => (value === null || value === undefined ? "∅" : typeof value === "object" ? JSON.stringify(value) : String(value));

export default async function FuelAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead && !recordsRead) return <NoAccess title="ประวัติการแก้ไข" need="fuel_stock:read หรือ fuel_records:read" />;

  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;
  const table = AUDIT_TABLES.includes(sp.table as AuditTable) ? (sp.table as AuditTable) : null;
  const who = typeof sp.who === "string" ? sp.who.trim().toLowerCase() : "";

  const entries = (await listAuditLog(supabase, { ...bangkokDayRange(from, to), table })).filter(
    (e) => !who || (e.changedByName ?? "").toLowerCase().includes(who)
  );

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ประวัติการแก้ไข</h1>
        </div>
      </div>
      <FuelNav active="/admin/fuel/audit" />

      <form className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="table">ประเภทข้อมูล</Label>
          <NativeSelect id="table" name="table" defaultValue={table ?? ""}>
            <NativeSelectOption value="">ทั้งหมด</NativeSelectOption>
            {AUDIT_TABLES.map((t) => (
              <NativeSelectOption key={t} value={t}>{AUDIT_TABLE_LABELS[t]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="who">ผู้แก้ไข</Label>
          <Input id="who" name="who" defaultValue={who} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="from">ตั้งแต่</Label>
          <Input id="from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="to">ถึง</Label>
          <Input id="to" name="to" type="date" defaultValue={to} />
        </div>
        <Button type="submit" variant="outline">กรอง</Button>
      </form>

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">ไม่มีประวัติในช่วงนี้</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>เวลา</TableHead>
              <TableHead>ผู้แก้ไข</TableHead>
              <TableHead>ข้อมูล</TableHead>
              <TableHead>การกระทำ</TableHead>
              <TableHead>รายละเอียด (เดิม → ใหม่)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap align-top">{fmtDateTime(e.changedAt)}</TableCell>
                <TableCell className="align-top">{e.changedByName ?? "ระบบ"}</TableCell>
                <TableCell className="align-top">{AUDIT_TABLE_LABELS[e.tableName]}</TableCell>
                <TableCell className="align-top">
                  <Badge variant={e.action === "delete" ? "destructive" : "secondary"}>{ACTION_LABELS[e.action]}</Badge>
                </TableCell>
                <TableCell>
                  <ul className="flex flex-col gap-0.5 text-xs">
                    {e.changes.map((c) => (
                      <li key={c.field}>
                        <code>{c.field}</code>: {show(c.before)} → {show(c.after)}
                      </li>
                    ))}
                  </ul>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Typecheck and lint.** Run `npx tsc --noEmit && npx eslint app/admin/fuel`.

- [ ] **Step 5: Commit.**

```bash
git add app/admin/fuel/vehicles app/admin/fuel/reports app/admin/fuel/audit
git commit -m "feat(fuel): add vehicle history, monthly report and audit pages

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 15: CSV export and attachment routes

**Files:**
- Create: `app/admin/fuel/export/route.ts`, `app/admin/fuel/attachment/[kind]/[id]/route.ts`

- [ ] **Step 1: Read `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`.** Check the dynamic `params` signature (the `RouteContext` helper type vs. `{ params: Promise<...> }`). Use whatever the doc shows.

- [ ] **Step 2: Write `app/admin/fuel/export/route.ts`.**

```ts
import { listLedger } from "@/lib/fuel/depots";
import { toCsv } from "@/lib/fuel/csv";
import { bangkokDayRange, isMonth, isYmd } from "@/lib/fuel/dates";
import { monthlySummary, monthlySummaryCsv } from "@/lib/fuel/reports";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

function csvResponse(body: string, filename: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const supabase = await createServerActionSupabaseClient();

  try {
    if (url.searchParams.get("kind") === "monthly") {
      const month = url.searchParams.get("month") ?? "";
      if (!isMonth(month)) return new Response("invalid month", { status: 400 });
      return csvResponse(monthlySummaryCsv(await monthlySummary(supabase, month)), `fuel-monthly-${month}.csv`);
    }

    const depotId = url.searchParams.get("depot");
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    if (!depotId || !isYmd(from) || !isYmd(to)) return new Response("invalid range", { status: 400 });

    const rows = await listLedger(supabase, { depotId, ...bangkokDayRange(from, to) });
    const body = toCsv(
      ["วันเวลา", "ประเภท", "รายละเอียด", "ลิตร", "คงเหลือ", "ผู้บันทึก"],
      rows.map((r) => [
        new Date(r.occurredAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }),
        r.kind === "receipt" ? "รับ" : "จ่าย",
        r.label,
        r.deltaLitres.toFixed(2),
        r.runningBalance.toFixed(2),
        r.recordedBy,
      ])
    );
    return csvResponse(body, `fuel-ledger-${from}-${to}.csv`);
  } catch (err) {
    if (err instanceof PermissionDeniedError) return new Response("forbidden", { status: 403 });
    throw err;
  }
}
```

- [ ] **Step 3: Write `app/admin/fuel/attachment/[kind]/[id]/route.ts`.** Receipt files need `fuel_stock:read` (checked in `getReceipt`), and issue photos need `fuel_records:read` (checked in `getIssue`).

```ts
import { signFuelAttachment } from "@/lib/fuel/attachments";
import { getIssue } from "@/lib/fuel/issues";
import { getReceipt } from "@/lib/fuel/receipts";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const supabase = await createServerActionSupabaseClient();

  try {
    const path =
      kind === "receipt"
        ? (await getReceipt(supabase, id))?.attachmentPath
        : kind === "issue"
          ? (await getIssue(supabase, id))?.photoPath
          : null;
    if (!path) return new Response("not found", { status: 404 });
    return Response.redirect(await signFuelAttachment(path), 302);
  } catch (err) {
    if (err instanceof PermissionDeniedError) return new Response("forbidden", { status: 403 });
    throw err;
  }
}
```

- [ ] **Step 4: Typecheck and lint.** Run `npx tsc --noEmit && npx eslint app/admin/fuel`.

- [ ] **Step 5: Commit.**

```bash
git add app/admin/fuel/export "app/admin/fuel/attachment"
git commit -m "feat(fuel): add CSV export and attachment routes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 16: Docs, permission labels, domain glossary

**Files:**
- Create: `docs/adr/0010-fuel-depot-balance-derived-from-editable-records.md`
- Modify: `app/admin/permissions/permission-labels.ts`, `docs/adr/0009-employee-app-issues-its-own-tokens.md`, `CONTEXT.md` (edit, do not stage)

- [ ] **Step 1: Write the ADR.**

```markdown
# Fuel depot balance is derived from editable records, guarded by an audit log

The first fuel module (ADR-0006/0007/0008, removed 2026-09-24) used an immutable movement ledger with second-approver reversals, adjustments and corrections, a single company stock point plus tanker vehicles, and an External App API. It did not match how the business works: fuel is recorded by back-office staff, several depots exist, mistakes are fixed by editing, and nobody wanted approval queues.

We now store only the business records — Fuel Depots (with an opening balance), Fuel Receipts and Fuel Issues — and derive every balance as opening + Σ receipts − Σ issues. Records can be edited or deleted; each insert/update/delete is copied to `fuel_audit_log` by a trigger with the acting admin. Every write goes through a Postgres function that locks the affected depot rows (in id order) and rejects any result where a depot's balance would leave `0 ≤ balance ≤ capacity`, including edits that move a record between depots.

## Consequences

- There is no cached balance to drift; correctness depends only on the records and the lock-then-check functions.
- History is recoverable only through the audit log, not through the records themselves. Auditability is weaker than an immutable ledger — a deliberate trade for simplicity.
- Backdated records can make the *running* balance negative at some past moment even though the current balance is valid; the range rule applies to the total, not chronologically.
- Writes use the service-role client, so `auth.uid()` is null inside the functions; the actor is passed as `p_actor` and exposed to the audit trigger through the transaction-local setting `fuel.actor_id`.
```

- [ ] **Step 2: Update the permission labels** in `app/admin/permissions/permission-labels.ts`:

```ts
  fuel_stock: {
    label: "คลังน้ำมัน",
    description: "คลัง ชนิดน้ำมัน และการรับน้ำมันเข้าคลัง",
  },
  fuel_records: {
    label: "จ่ายน้ำมันเข้ารถ",
    description: "บันทึกการจ่ายน้ำมันเข้ารถและประวัติรายคัน",
  },
```

- [ ] **Step 3: Update ADR-0009 so it no longer points at the deleted ADR-0006.** Replace the title and first two paragraphs with:

```markdown
# Employee App auth: emp-hr issues its own tokens

The Employee App's domains (attendance, leave, payslips, profile) need a JWT-carried `person_id`, but the credential they authenticate against (the Employee App Credential's bcrypt hash) lives only in this system's `people` table and is never shared out. We decided the Employee App's login therefore happens here: a new endpoint verifies phone + bcrypt password directly against `people`, checks the Employee's employment status, and this system mints both the short-lived access token and the longer-lived refresh token itself, using a shared secret (HS256) rather than a key pair, since the same system that signs also verifies — there is no external signer to hand a private key to.

(An earlier, externally-signed RS256 token model for a Fueling API existed alongside this one; it was removed with the fuel module rebuild on 2026-09-24, see ADR-0010.)
```
Then in "Consequences", replace `for every domain except Fueling, which keeps its original externally-signed-token model unchanged` with `for every Employee App domain`.

- [ ] **Step 4: Update `CONTEXT.md`.** Edit it, but do not stage it; see ground rule 2.
  - **External App** entry: replace it with `A separate application that employees use directly. For the Employee App API (attendance, leave, payslips, profile), this system owns login and session issuance (ADR-0009) — the External App only holds the resulting tokens.`
  - **Employee App Credential** entry: delete the clause `; Fueling's separate External App Identity Token flow never touches it`.
  - Delete the whole **External App Identity Token** entry.
  - **Employee App Access Token** entry: change `(attendance, leave, payslips, profile — everything except Fueling)` to `(attendance, leave, payslips, profile)`. Delete `, unlike the External App Identity Token,`. Change the `_Avoid_` line to `_Avoid_: Auth Login, session token`.
  - Delete every entry from **Fueling** through **Fuel Records Permission**, inclusive. Put these entries in their place:

```markdown
**Fuel Type**:
A kind of fuel the company stocks (e.g. ดีเซล, แก๊สโซฮอล์ 95), managed by admins. Each Fuel Depot holds exactly one Fuel Type, fixed once the depot has records.
_Avoid_: Fuel grade, product

**Fuel Depot**:
An admin-created, capacity-limited place where fuel is stored (คลังน้ำมัน). Holds one Fuel Type, a low-stock threshold and an opening balance. Its balance is always derived: opening balance + Fuel Receipts − Fuel Issues, and must stay between zero and capacity after every change. A depot with records is deactivated, never deleted. There are no transfers between depots.
_Avoid_: Fuel Stock Point, warehouse, tank

**Fuel Receipt**:
Fuel bought from a supplier and received into one Fuel Depot: litres, Thai-baht unit price (4 decimals) with a system total (2 decimals), receipt date/time, optional free-text supplier name, optional document number (duplicates warn but are allowed), optional document file and note. Editable and deletable; every change is audited.
_Avoid_: Fuel Supplier registry, stock adjustment

**Fuel Issue**:
Fuel dispensed from one Fuel Depot into one active company Vehicle, recorded by back-office staff: receiving Employee (defaults to the Vehicle's assignee), date/time, litres, optional odometer or engine-hours reading, optional photo and note. Editable and deletable; every change is audited.
_Avoid_: Fueling, fuel allowance

**Fuel Audit Log**:
The record of every insert, update and delete on Fuel Types, Fuel Depots, Fuel Receipts and Fuel Issues, with old and new values and the acting admin. It is the only history of edited or deleted fuel records.
_Avoid_: Ledger, reversal

**Fuel Stock Permission**:
The `fuel_stock` permission-matrix resource governing Fuel Types, Fuel Depots and Fuel Receipts.
_Avoid_: Fuel Records Permission

**Fuel Records Permission**:
The `fuel_records` permission-matrix resource governing Fuel Issues and per-vehicle fuel history.
_Avoid_: Fuel Stock Permission
```
  - Decisions log: delete the four fuel lines (`External App Fueling integration uses a server API…`, `Fueling API identity is…ADR-0006`, `Fuel stock is an immutable atomic ledger…ADR-0007`, `Tanker Vehicle carries…ADR-0008`). Change the Employee App line to end at `(HS256); see ADR-0009.`, dropping `, distinct from Fueling's externally-signed model`. Add: `- Fuel depot balances are derived from editable receipts/issues with a trigger-written audit log; see ADR-0010.`

- [ ] **Step 5: Verify no stale references remain.**

```bash
grep -rnE "ADR-000[678]|Fueling|Tanker|External App Identity Token|Fuel Stock Point" CONTEXT.md docs app lib README.md | grep -v "docs/superpowers/" || echo CLEAN
```
Expected: `CLEAN`. The one exception is ADR-0010's own sentence about ADR-0006/0007/0008 having been removed, which is intentional.

- [ ] **Step 6: Commit, without `CONTEXT.md`.**

```bash
git add docs/adr/0010-fuel-depot-balance-derived-from-editable-records.md app/admin/permissions/permission-labels.ts docs/adr/0009-employee-app-issues-its-own-tokens.md
git commit -m "docs(fuel): record depot balance ADR and update fuel glossary labels

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
If ADR-0009 is still untracked (check with `git status --short docs/adr`), stage it anyway. It is untouched user work otherwise, so mention it in the final report.

---

### Task 17: Full verification

- [ ] **Step 1: Run the full automated suite.**

```bash
npx tsc --noEmit && npm run lint && npm test && npm run build
```
Expected: all four succeed. Fix any failure before continuing.

- [ ] **Step 2: Manual end-to-end pass in the browser.** Use the `run` skill, or `npm run dev` with Chrome. Leave the browser logged in when finished. As the Owner:
  1. `/admin/fuel/settings`: create depot A (ดีเซล, capacity 1000, warning 200, opening 100) and depot B (ดีเซล, capacity 500, opening 0).
  2. `/admin/fuel`: click **รับน้ำมัน**, choose A, 500 litres at 31.50 with document `INV-1`, and attach a PDF. The total should show 15,750.00. Save. A should show 600.
  3. Open **รับน้ำมัน** again and type `INV-1`, then leave the field. A duplicate warning should appear. Cancel.
  4. Click **จ่ายน้ำมัน**, choose A and a vehicle. The assignee should fill in automatically. Enter 700 litres. You should get the Thai error `ขาดอีก 100.00 ลิตร` inside the modal. Change it to 100 litres with odometer 12000 and save. A should show 500.
  5. Record a second issue for the same vehicle: 50 litres, odometer 12600. The modal should show `ครั้งก่อน: 12,000`.
  6. On the depot A page, the running balance column should read correctly. Edit the first receipt and change it to 450 litres. The balances should update. Delete the second issue and confirm the balance restores.
  7. The **ไฟล์** link should open the PDF through a signed URL.
  8. `/admin/fuel/vehicles`: select the vehicle. It should show 600 distance and 12.00 per litre.
  9. `/admin/fuel/reports`: check the current month's numbers, then download the CSV. It should open in Excel with Thai text intact.
  10. `/admin/fuel/audit`: the create, edit and delete rows should show field diffs and the Owner's name.
  11. Deactivate depot B. It should vanish from the modal dropdowns. Try deleting A in settings; the button should not be shown. B can be deleted.
  12. As an admin with only `fuel_records` C/R, the admin should see **จ่ายน้ำมัน** but not **รับน้ำมัน**. Settings and reports should show the no-access message.

- [ ] **Step 3: Report back to the user.** Include:
  - the backup path from Task 1
  - that the migration was applied **locally only**, and that `supabase db push` (or the equivalent) is needed for the linked project when they are ready
  - that the migration deletes all old fuel data on whatever database it runs against
  - the unstaged edits in `CONTEXT.md` and `lib/vehicles.ts` that belong with their other uncommitted work
  - that the old `fuel-evidence` storage bucket remains and can be emptied/deleted from the Supabase dashboard if desired
