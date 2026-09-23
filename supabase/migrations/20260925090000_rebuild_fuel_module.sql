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
