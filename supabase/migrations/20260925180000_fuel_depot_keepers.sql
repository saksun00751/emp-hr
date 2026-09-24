-- Fuel depot keepers (docs/superpowers/specs/2026-09-25-fuel-depot-keepers-design.md, ADR-0013).
-- Employees assigned to a depot replace the depot <-> vehicle link; keepers may
-- receive fuel from suppliers (with price) and transfer into their depots from
-- the Employee App.

-- ---------------------------------------------------------------------------
-- 1. Keepers on the depot, migrated from the vehicle link
-- ---------------------------------------------------------------------------
alter table public.fuel_depots
  add column keeper_person_ids uuid[] not null default '{}';
create index fuel_depots_keeper_person_ids_idx on public.fuel_depots using gin (keeper_person_ids);

-- The linked vehicle's current assignee becomes the keeper.
update public.fuel_depots d
set keeper_person_ids = array[v.assigned_employee_id]
from public.vehicles v
where d.vehicle_id = v.id and v.assigned_employee_id is not null;

drop function if exists public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean, uuid);
drop index if exists public.fuel_depots_vehicle_id_key;
alter table public.fuel_depots drop column vehicle_id;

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

create or replace function public.fuel_save_depot(
  p_actor uuid,
  p_id uuid,
  p_name text,
  p_fuel_type_id uuid,
  p_capacity numeric,
  p_low_stock numeric,
  p_opening numeric,
  p_is_active boolean,
  p_keeper_ids uuid[] default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_depots%rowtype;
  saved_id uuid;
  keepers uuid[];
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

  -- null = leave unchanged (empty on create), empty = clear, otherwise replace.
  if p_keeper_ids is null then
    keepers := case when p_id is null then '{}'::uuid[] else old_row.keeper_person_ids end;
  else
    select coalesce(array_agg(distinct k), '{}'::uuid[]) into keepers from unnest(p_keeper_ids) k;
    if exists (select 1 from unnest(keepers) k where k is null)
       or (select count(*) from people where id = any (keepers) and anonymized_at is null) <> cardinality(keepers) then
      raise exception using message = 'FUEL_KEEPER_INVALID';
    end if;
  end if;

  if p_id is null then
    insert into fuel_depots (name, fuel_type_id, capacity_litres, low_stock_litres, opening_balance_litres, is_active, keeper_person_ids, created_by, updated_by)
    values (btrim(p_name), p_fuel_type_id, p_capacity, p_low_stock, p_opening, p_is_active, keepers, p_actor, p_actor)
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
        keeper_person_ids = keepers, updated_at = now(), updated_by = p_actor
    where id = p_id
    returning id into saved_id;
  end if;

  perform fuel_assert_depot_in_range(saved_id);
  return saved_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Receipts recorded from the app
-- ---------------------------------------------------------------------------
alter table public.fuel_receipts
  add column extra_attachment_paths text[] not null default '{}',
  add column recorded_via text not null default 'admin' check (recorded_via in ('admin', 'app')),
  add column created_by_person uuid references public.people(id) on delete set null,
  add column client_request_id uuid,
  add constraint fuel_receipts_extra_attachments_max check (cardinality(extra_attachment_paths) <= 2);
create unique index fuel_receipts_client_request_id_key on public.fuel_receipts (client_request_id) where client_request_id is not null;

drop function if exists public.fuel_save_receipt(uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, text, text);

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
  p_note text,
  p_extra_attachment_paths text[] default '{}',
  p_via text default 'admin',
  p_person_actor uuid default null,
  p_client_request_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_receipts%rowtype;
  depot fuel_depots%rowtype;
  saved_id uuid;
  existing_id uuid;
begin
  perform fuel_set_actor(p_actor, p_person_actor);

  if p_id is not null then
    select * into old_row from fuel_receipts where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
    perform fuel_lock_depots(array[old_row.depot_id, p_depot_id]);
  else
    perform fuel_lock_depots(array[p_depot_id]);

    -- Idempotent retry; see fuel_save_issue. The unique index is the backstop.
    if p_client_request_id is not null then
      select id into existing_id from fuel_receipts where client_request_id = p_client_request_id;
      if found then
        return existing_id;
      end if;
    end if;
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
    begin
      insert into fuel_receipts (depot_id, received_at, litres, unit_price, supplier_name, document_no, attachment_path,
                                 extra_attachment_paths, note, recorded_via, created_by_person, client_request_id,
                                 created_by, updated_by)
      values (p_depot_id, p_received_at, p_litres, p_unit_price, nullif(btrim(p_supplier_name), ''),
              nullif(btrim(p_document_no), ''), p_attachment_path, coalesce(p_extra_attachment_paths, '{}'),
              nullif(btrim(p_note), ''), p_via, p_person_actor, p_client_request_id, p_actor, p_actor)
      returning id into saved_id;
    exception when unique_violation then
      if p_client_request_id is not null then
        select id into existing_id from fuel_receipts where client_request_id = p_client_request_id;
        if found then
          return existing_id;
        end if;
      end if;
      raise;
    end;
  else
    -- Back-office edits keep the app-only fields (extra documents, source,
    -- person, client request id) unless new extra documents are passed.
    update fuel_receipts
    set depot_id = p_depot_id, received_at = p_received_at, litres = p_litres, unit_price = p_unit_price,
        supplier_name = nullif(btrim(p_supplier_name), ''), document_no = nullif(btrim(p_document_no), ''),
        attachment_path = p_attachment_path, note = nullif(btrim(p_note), ''),
        extra_attachment_paths = case
          when coalesce(cardinality(p_extra_attachment_paths), 0) > 0 then p_extra_attachment_paths
          else old_row.extra_attachment_paths end,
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

-- ---------------------------------------------------------------------------
-- 3. Ledger: receipts show their real source, extra documents and recorder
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
           ((case when r.attachment_path is not null then 1 else 0 end)
             + (select count(*) from unnest(r.extra_attachment_paths) x where x is not null))::integer as file_count,
           null::numeric as meter_before, null::numeric as meter_after, r.recorded_via,
           r.created_by, r.created_by_person, r.created_at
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
-- 4. Grants: service role only
-- ---------------------------------------------------------------------------
revoke all on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean, uuid[]) from public, anon, authenticated;
grant execute on function public.fuel_save_depot(uuid, uuid, text, uuid, numeric, numeric, numeric, boolean, uuid[]) to service_role;

revoke all on function public.fuel_save_receipt(uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, text, text, text[], text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_save_receipt(uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, text, text, text[], text, uuid, uuid) to service_role;

revoke all on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.fuel_ledger(uuid, timestamptz, timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
