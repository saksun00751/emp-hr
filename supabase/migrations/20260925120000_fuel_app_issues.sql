-- Fuel Employee App API (docs/superpowers/specs/2026-09-24-fuel-employee-app-api-design.md, ADR-0011).
-- Adds meters, extra photos, provenance and idempotency to fuel_issues and
-- teaches fuel_save_issue / the audit trigger about app-recorded issues.

alter table public.fuel_issues
  add column meter_before numeric(12,2),
  add column meter_after numeric(12,2),
  add column extra_photo_paths text[] not null default '{}',
  add column recorded_via text not null default 'admin' check (recorded_via in ('admin', 'app')),
  add column created_by_person uuid references public.people(id) on delete set null,
  add column client_request_id uuid;

create unique index fuel_issues_client_request_id_key
  on public.fuel_issues (client_request_id) where client_request_id is not null;

alter table public.fuel_issues add constraint fuel_issues_meters_check
  check ((meter_before is null and meter_after is null)
      or (meter_before is not null and meter_after is not null and meter_after > meter_before
          and litres = round(meter_after - meter_before, 2)));
alter table public.fuel_issues add constraint fuel_issues_extra_photos_max
  check (cardinality(extra_photo_paths) <= 2);

alter table public.fuel_audit_log
  add column changed_by_person uuid references public.people(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Audit: also record the Employee App person, when there is one
-- ---------------------------------------------------------------------------
create or replace function public.fuel_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := nullif(current_setting('fuel.actor_id', true), '')::uuid;
  actor_person uuid := nullif(current_setting('fuel.actor_person_id', true), '')::uuid;
begin
  if tg_op = 'INSERT' then
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by, changed_by_person)
    values (tg_table_name, new.id, 'insert', null, to_jsonb(new), actor, actor_person);
  elsif tg_op = 'UPDATE' then
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by, changed_by_person)
    values (tg_table_name, new.id, 'update', to_jsonb(old), to_jsonb(new), actor, actor_person);
  else
    insert into fuel_audit_log (table_name, row_id, action, old_data, new_data, changed_by, changed_by_person)
    values (tg_table_name, old.id, 'delete', to_jsonb(old), null, actor, actor_person);
  end if;
  return null;
end;
$$;

-- The one-argument version is replaced by a two-argument one whose second
-- argument defaults, so existing `fuel_set_actor(p_actor)` calls still work.
drop function if exists public.fuel_set_actor(uuid);
create or replace function public.fuel_set_actor(p_actor uuid, p_person uuid default null)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform set_config('fuel.actor_id', coalesce(p_actor::text, ''), true);
  perform set_config('fuel.actor_person_id', coalesce(p_person::text, ''), true);
end;
$$;

revoke all on function public.fuel_set_actor(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_set_actor(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- fuel_save_issue
-- ---------------------------------------------------------------------------
drop function if exists public.fuel_save_issue(uuid, uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, text, text);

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
  p_note text,
  p_meter_before numeric default null,
  p_meter_after numeric default null,
  p_extra_photo_paths text[] default '{}',
  p_via text default 'admin',
  p_person_actor uuid default null,
  p_client_request_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  old_row fuel_issues%rowtype;
  depot fuel_depots%rowtype;
  saved_id uuid;
  existing_id uuid;
begin
  perform fuel_set_actor(p_actor, p_person_actor);

  if p_id is not null then
    select * into old_row from fuel_issues where id = p_id for update;
    if not found then
      raise exception using message = 'FUEL_NOT_FOUND';
    end if;
    perform fuel_lock_depots(array[old_row.depot_id, p_depot_id]);
  else
    perform fuel_lock_depots(array[p_depot_id]);

    -- Idempotent retry. Checked after the depot lock: a concurrent twin has
    -- either committed its row already (visible to this fresh statement
    -- snapshot) or is still waiting for the lock. The unique index below is
    -- the backstop when the twin targets a different depot.
    if p_client_request_id is not null then
      select id into existing_id from fuel_issues where client_request_id = p_client_request_id;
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
  if (p_id is null or old_row.vehicle_id <> p_vehicle_id)
     and not exists (select 1 from vehicles where id = p_vehicle_id and is_active) then
    raise exception using message = 'FUEL_VEHICLE_INACTIVE';
  end if;

  if p_id is null then
    begin
      insert into fuel_issues (depot_id, vehicle_id, employee_id, issued_at, litres, odometer, photo_path, note,
                               meter_before, meter_after, extra_photo_paths, recorded_via, created_by_person,
                               client_request_id, created_by, updated_by)
      values (p_depot_id, p_vehicle_id, p_employee_id, p_issued_at, p_litres, p_odometer, p_photo_path,
              nullif(btrim(p_note), ''), p_meter_before, p_meter_after, coalesce(p_extra_photo_paths, '{}'),
              p_via, p_person_actor, p_client_request_id, p_actor, p_actor)
      returning id into saved_id;
    exception when unique_violation then
      if p_client_request_id is not null then
        select id into existing_id from fuel_issues where client_request_id = p_client_request_id;
        if found then
          return existing_id;
        end if;
      end if;
      raise;
    end;
  else
    -- Back-office edits do not send meters or extra photos. Keep them, unless
    -- the litres changed: then the meters no longer add up, so they are cleared.
    update fuel_issues
    set depot_id = p_depot_id, vehicle_id = p_vehicle_id, employee_id = p_employee_id, issued_at = p_issued_at,
        litres = p_litres, odometer = p_odometer, photo_path = p_photo_path, note = nullif(btrim(p_note), ''),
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
    if old_row.depot_id <> p_depot_id then
      perform fuel_assert_depot_in_range(old_row.depot_id);
    end if;
  end if;

  perform fuel_assert_depot_in_range(p_depot_id);
  return saved_id;
end;
$$;

revoke all on function public.fuel_save_issue(uuid, uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, numeric, numeric, text[], text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.fuel_save_issue(uuid, uuid, uuid, uuid, uuid, timestamptz, numeric, numeric, text, text, numeric, numeric, text[], text, uuid, uuid) to service_role;
