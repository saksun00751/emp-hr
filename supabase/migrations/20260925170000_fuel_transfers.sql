-- Fuel transfers and vehicle-linked depots
-- (docs/superpowers/specs/2026-09-25-fuel-transfers-design.md, ADR-0012).
-- A depot may back one vehicle (its cargo tank); fuel moves between depots of
-- the same fuel type through fuel_transfers.

-- ---------------------------------------------------------------------------
-- 1. Depot <-> vehicle link
-- ---------------------------------------------------------------------------
alter table public.fuel_depots
  add column vehicle_id uuid references public.vehicles(id) on delete restrict;
create unique index fuel_depots_vehicle_id_key on public.fuel_depots (vehicle_id) where vehicle_id is not null;

create or replace function public.prevent_vehicle_retire_with_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.is_active and not new.is_active and new.assigned_employee_id is not null then
    raise exception 'vehicle must be unassigned before retirement';
  end if;
  if old.is_active and not new.is_active
     and exists (select 1 from fuel_depots where vehicle_id = new.id and is_active) then
    raise exception 'vehicle must be unlinked from its fuel depot before retirement';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Transfers
-- ---------------------------------------------------------------------------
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

create trigger fuel_transfers_audit after insert or update or delete on public.fuel_transfers
for each row execute function public.fuel_audit();

alter table public.fuel_transfers enable row level security;
create policy fuel_transfers_select on public.fuel_transfers for select to authenticated
using (public.has_fuel_grant('fuel_stock', 'read'));
create policy fuel_transfers_active_account_guard on public.fuel_transfers as restrictive
for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());

drop policy fuel_audit_log_select on public.fuel_audit_log;
create policy fuel_audit_log_select on public.fuel_audit_log for select to authenticated
using (
  case when table_name = 'fuel_issues'
    then public.has_fuel_grant('fuel_records', 'read')
    else public.has_fuel_grant('fuel_stock', 'read') -- receipts, transfers, depots, types
  end
);

-- ---------------------------------------------------------------------------
-- 3. Balance: opening + received - issued + transferred in - transferred out
-- ---------------------------------------------------------------------------
create or replace view public.fuel_depot_balances as
select
  d.id as depot_id,
  d.opening_balance_litres,
  coalesce(r.litres, 0)::numeric(14,2) as received_litres,
  coalesce(i.litres, 0)::numeric(14,2) as issued_litres,
  (d.opening_balance_litres + coalesce(r.litres, 0) - coalesce(i.litres, 0)
    + coalesce(ti.litres, 0) - coalesce(tf.litres, 0))::numeric(14,2) as balance_litres,
  coalesce(ti.litres, 0)::numeric(14,2) as transferred_in_litres,
  coalesce(tf.litres, 0)::numeric(14,2) as transferred_out_litres
from public.fuel_depots d
left join (select depot_id, sum(litres) as litres from public.fuel_receipts group by depot_id) r on r.depot_id = d.id
left join (select depot_id, sum(litres) as litres from public.fuel_issues group by depot_id) i on i.depot_id = d.id
left join (select to_depot_id, sum(litres) as litres from public.fuel_transfers group by to_depot_id) ti on ti.to_depot_id = d.id
left join (select from_depot_id, sum(litres) as litres from public.fuel_transfers group by from_depot_id) tf on tf.from_depot_id = d.id;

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
    - coalesce((select sum(litres) from fuel_issues where depot_id = p_depot_id), 0)
    + coalesce((select sum(litres) from fuel_transfers where to_depot_id = p_depot_id), 0)
    - coalesce((select sum(litres) from fuel_transfers where from_depot_id = p_depot_id), 0);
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
-- 4. Depots: vehicle link, transfers count as records
-- ---------------------------------------------------------------------------
drop function if exists public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean);

create or replace function public.fuel_save_depot(
  p_actor uuid,
  p_id uuid,
  p_name text,
  p_fuel_type_id uuid,
  p_capacity numeric,
  p_low_stock numeric,
  p_opening numeric,
  p_is_active boolean,
  p_vehicle_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_depots%rowtype;
  saved_id uuid;
  violated text;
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

  if p_vehicle_id is not null and (p_id is null or old_row.vehicle_id is distinct from p_vehicle_id) then
    if not exists (select 1 from vehicles where id = p_vehicle_id and is_active) then
      raise exception using message = 'FUEL_VEHICLE_INACTIVE';
    end if;
    if exists (select 1 from fuel_depots where vehicle_id = p_vehicle_id and id is distinct from p_id) then
      raise exception using message = 'FUEL_VEHICLE_ALREADY_LINKED';
    end if;
  end if;

  begin
    if p_id is null then
      insert into fuel_depots (name, fuel_type_id, capacity_litres, low_stock_litres, opening_balance_litres, is_active, vehicle_id, created_by, updated_by)
      values (btrim(p_name), p_fuel_type_id, p_capacity, p_low_stock, p_opening, p_is_active, p_vehicle_id, p_actor, p_actor)
      returning id into saved_id;
    else
      if old_row.fuel_type_id <> p_fuel_type_id
         and (exists (select 1 from fuel_receipts where depot_id = p_id)
              or exists (select 1 from fuel_issues where depot_id = p_id)
              or exists (select 1 from fuel_transfers where from_depot_id = p_id or to_depot_id = p_id)) then
        raise exception using message = 'FUEL_TYPE_LOCKED',
          detail = json_build_object('depot_name', old_row.name)::text;
      end if;
      update fuel_depots
      set name = btrim(p_name), fuel_type_id = p_fuel_type_id, capacity_litres = p_capacity,
          low_stock_litres = p_low_stock, opening_balance_litres = p_opening, is_active = p_is_active,
          vehicle_id = p_vehicle_id, updated_at = now(), updated_by = p_actor
      where id = p_id
      returning id into saved_id;
    end if;
  exception when unique_violation then
    get stacked diagnostics violated = constraint_name;
    if violated = 'fuel_depots_vehicle_id_key' then
      raise exception using message = 'FUEL_VEHICLE_ALREADY_LINKED';
    end if;
    raise;
  end;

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
     or exists (select 1 from fuel_issues where depot_id = p_id)
     or exists (select 1 from fuel_transfers where from_depot_id = p_id or to_depot_id = p_id) then
    raise exception using message = 'FUEL_DEPOT_HAS_RECORDS',
      detail = json_build_object('depot_name', old_row.name)::text;
  end if;
  delete from fuel_depots where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Transfers
-- ---------------------------------------------------------------------------
create or replace function public.fuel_save_transfer(
  p_actor uuid,
  p_id uuid,
  p_from uuid,
  p_to uuid,
  p_at timestamptz,
  p_litres numeric,
  p_meter_before numeric default null,
  p_meter_after numeric default null,
  p_photo_path text default null,
  p_extra_photo_paths text[] default '{}',
  p_note text default null,
  p_via text default 'admin',
  p_person_actor uuid default null,
  p_client_request_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_transfers%rowtype;
  from_depot fuel_depots%rowtype;
  to_depot fuel_depots%rowtype;
  saved_id uuid;
  existing_id uuid;
begin
  perform fuel_set_actor(p_actor, p_person_actor);

  if p_from = p_to then
    raise exception using message = 'FUEL_SAME_DEPOT';
  end if;

  if p_id is not null then
    select * into old_row from fuel_transfers where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
    perform fuel_lock_depots(array[old_row.from_depot_id, old_row.to_depot_id, p_from, p_to]);
  else
    perform fuel_lock_depots(array[p_from, p_to]);

    -- Idempotent retry; see fuel_save_issue. The unique index is the backstop.
    if p_client_request_id is not null then
      select id into existing_id from fuel_transfers where client_request_id = p_client_request_id;
      if found then
        return existing_id;
      end if;
    end if;
  end if;

  select * into from_depot from fuel_depots where id = p_from;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  select * into to_depot from fuel_depots where id = p_to;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;

  if not from_depot.is_active and (p_id is null or old_row.from_depot_id <> p_from) then
    raise exception using message = 'FUEL_DEPOT_INACTIVE',
      detail = json_build_object('depot_name', from_depot.name)::text;
  end if;
  if not to_depot.is_active and (p_id is null or old_row.to_depot_id <> p_to) then
    raise exception using message = 'FUEL_DEPOT_INACTIVE',
      detail = json_build_object('depot_name', to_depot.name)::text;
  end if;
  if from_depot.fuel_type_id <> to_depot.fuel_type_id then
    raise exception using message = 'FUEL_TYPE_MISMATCH',
      detail = json_build_object('from_depot_name', from_depot.name, 'to_depot_name', to_depot.name)::text;
  end if;

  if p_id is null then
    begin
      insert into fuel_transfers (from_depot_id, to_depot_id, transferred_at, litres, meter_before, meter_after,
                                  photo_path, extra_photo_paths, note, recorded_via, created_by_person,
                                  client_request_id, created_by, updated_by)
      values (p_from, p_to, p_at, p_litres, p_meter_before, p_meter_after, p_photo_path,
              coalesce(p_extra_photo_paths, '{}'), nullif(btrim(p_note), ''), p_via, p_person_actor,
              p_client_request_id, p_actor, p_actor)
      returning id into saved_id;
    exception when unique_violation then
      if p_client_request_id is not null then
        select id into existing_id from fuel_transfers where client_request_id = p_client_request_id;
        if found then
          return existing_id;
        end if;
      end if;
      raise;
    end;
  else
    -- Like issues: back-office edits keep meters and extra photos unless the
    -- litres changed, in which case the meters no longer add up and are cleared.
    update fuel_transfers
    set from_depot_id = p_from, to_depot_id = p_to, transferred_at = p_at, litres = p_litres,
        photo_path = p_photo_path, note = nullif(btrim(p_note), ''),
        meter_before = case
          when p_meter_before is not null or p_meter_after is not null then p_meter_before
          when p_litres <> old_row.litres then null
          else old_row.meter_before end,
        meter_after = case
          when p_meter_before is not null or p_meter_after is not null then p_meter_after
          when p_litres <> old_row.litres then null
          else old_row.meter_after end,
        extra_photo_paths = case
          when coalesce(cardinality(p_extra_photo_paths), 0) > 0 then p_extra_photo_paths
          else old_row.extra_photo_paths end,
        updated_at = now(), updated_by = p_actor
    where id = p_id
    returning id into saved_id;
    if old_row.from_depot_id <> p_from and old_row.from_depot_id <> p_to then
      perform fuel_assert_depot_in_range(old_row.from_depot_id);
    end if;
    if old_row.to_depot_id <> p_to and old_row.to_depot_id <> p_from then
      perform fuel_assert_depot_in_range(old_row.to_depot_id);
    end if;
  end if;

  perform fuel_assert_depot_in_range(p_from);
  perform fuel_assert_depot_in_range(p_to);
  return saved_id;
end;
$$;

create or replace function public.fuel_delete_transfer(p_actor uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_transfers%rowtype;
begin
  perform fuel_set_actor(p_actor);
  select * into old_row from fuel_transfers where id = p_id for update;
  if not found then
    raise exception using message = 'FUEL_NOT_FOUND';
  end if;
  perform fuel_lock_depots(array[old_row.from_depot_id, old_row.to_depot_id]);
  delete from fuel_transfers where id = p_id;
  perform fuel_assert_depot_in_range(old_row.from_depot_id);
  perform fuel_assert_depot_in_range(old_row.to_depot_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Ledger: each transfer shows in both depots (out negative, in positive)
-- ---------------------------------------------------------------------------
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
  recorded_by text,
  file_count integer,
  meter_before numeric,
  meter_after numeric,
  recorded_via text
)
language sql
stable
set search_path = public
as $$
  with movements as (
    select 'receipt'::text as kind, r.id, r.depot_id, r.received_at as occurred_at, r.litres as delta,
           concat_ws(' · ', r.supplier_name, r.document_no) as label,
           (case when r.attachment_path is not null then 1 else 0 end)::integer as file_count,
           null::numeric as meter_before, null::numeric as meter_after, 'admin'::text as recorded_via,
           r.created_by, null::uuid as created_by_person, r.created_at
    from fuel_receipts r
    where p_depot_id is null or r.depot_id = p_depot_id
    union all
    select 'issue', i.id, i.depot_id, i.issued_at, -i.litres,
           concat_ws(' · ', v.license_plate, nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')),
           ((case when i.photo_path is not null then 1 else 0 end)
             + (select count(*) from unnest(i.extra_photo_paths) x where x is not null))::integer,
           i.meter_before, i.meter_after, i.recorded_via,
           i.created_by, i.created_by_person, i.created_at
    from fuel_issues i
    join vehicles v on v.id = i.vehicle_id
    join people p on p.id = i.employee_id
    where p_depot_id is null or i.depot_id = p_depot_id
    union all
    select 'transfer_out', t.id, t.from_depot_id, t.transferred_at, -t.litres,
           dt.name,
           ((case when t.photo_path is not null then 1 else 0 end)
             + (select count(*) from unnest(t.extra_photo_paths) x where x is not null))::integer,
           t.meter_before, t.meter_after, t.recorded_via,
           t.created_by, t.created_by_person, t.created_at
    from fuel_transfers t
    join fuel_depots dt on dt.id = t.to_depot_id
    where p_depot_id is null or t.from_depot_id = p_depot_id
    union all
    select 'transfer_in', t.id, t.to_depot_id, t.transferred_at, t.litres,
           df.name,
           ((case when t.photo_path is not null then 1 else 0 end)
             + (select count(*) from unnest(t.extra_photo_paths) x where x is not null))::integer,
           t.meter_before, t.meter_after, t.recorded_via,
           t.created_by, t.created_by_person, t.created_at
    from fuel_transfers t
    join fuel_depots df on df.id = t.from_depot_id
    where p_depot_id is null or t.to_depot_id = p_depot_id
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
  select r.kind, r.id, r.depot_id, r.depot_name, r.occurred_at, r.delta, r.running_balance, r.label,
         r.file_count > 0, coalesce(pr.display_name, pr.username, nullif(btrim(concat_ws(' ', pp.first_name, pp.last_name)), '') || ' (แอป)'),
         r.file_count, r.meter_before, r.meter_after, r.recorded_via
  from running r
  left join profiles pr on pr.id = r.created_by
  left join people pp on pp.id = r.created_by_person
  where r.occurred_at >= p_from and r.occurred_at < p_to
  order by r.occurred_at desc, r.created_at desc, r.id desc, r.kind
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------
-- 7. Monthly summary with transferred litres
-- ---------------------------------------------------------------------------
drop function if exists public.fuel_monthly_summary(date);
create function public.fuel_monthly_summary(p_month date)
returns table (
  depot_id uuid,
  depot_name text,
  fuel_type_name text,
  is_active boolean,
  received_litres numeric,
  received_amount numeric,
  issued_litres numeric,
  transferred_in_litres numeric,
  transferred_out_litres numeric,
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
    coalesce((select sum(x.litres) from fuel_transfers x where x.to_depot_id = d.id and x.transferred_at >= b.start_at and x.transferred_at < b.end_at), 0),
    coalesce((select sum(x.litres) from fuel_transfers x where x.from_depot_id = d.id and x.transferred_at >= b.start_at and x.transferred_at < b.end_at), 0),
    d.opening_balance_litres
      + coalesce((select sum(r.litres) from fuel_receipts r where r.depot_id = d.id and r.received_at < b.end_at), 0)
      - coalesce((select sum(i.litres) from fuel_issues i where i.depot_id = d.id and i.issued_at < b.end_at), 0)
      + coalesce((select sum(x.litres) from fuel_transfers x where x.to_depot_id = d.id and x.transferred_at < b.end_at), 0)
      - coalesce((select sum(x.litres) from fuel_transfers x where x.from_depot_id = d.id and x.transferred_at < b.end_at), 0)
  from fuel_depots d
  join fuel_types t on t.id = d.fuel_type_id
  cross join bounds b
  order by d.name;
$$;

-- ---------------------------------------------------------------------------
-- 8. Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function public.fuel_assert_depot_in_range(uuid) from public, anon, authenticated;
grant execute on function public.fuel_assert_depot_in_range(uuid) to service_role;

revoke all on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean, uuid) from public, anon, authenticated;
grant execute on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean, uuid) to service_role;

revoke all on function public.fuel_delete_depot(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_delete_depot(uuid, uuid) to service_role;

revoke all on function public.fuel_save_transfer(uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, text, text[], text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_save_transfer(uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, numeric, text, text[], text, text, uuid, uuid) to service_role;

revoke all on function public.fuel_delete_transfer(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_delete_transfer(uuid, uuid) to service_role;

revoke all on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) to service_role;

revoke all on function public.fuel_monthly_summary(date) from public, anon, authenticated;
grant execute on function public.fuel_monthly_summary(date) to service_role;

revoke all on public.fuel_depot_balances from anon, authenticated;
grant select on public.fuel_depot_balances to service_role;

notify pgrst, 'reload schema';
