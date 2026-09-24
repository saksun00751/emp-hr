-- Fuel module foundation (CONTEXT.md; ADR-0007/0008).
-- Stock is represented by immutable movement headers + signed lines, with a
-- current-balance cache protected by transactional functions in the API layer.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fuel-evidence', 'fuel-evidence', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records'));

alter table public.permission_preset_grants
  drop constraint if exists permission_preset_grants_resource_check;
alter table public.permission_preset_grants
  add constraint permission_preset_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records'));

alter table public.vehicles
  drop constraint if exists vehicles_vehicle_type_check;
alter table public.vehicles
  add constraint vehicles_vehicle_type_check
  check (vehicle_type in ('sedan', 'pickup', 'van', 'motorcycle', 'tanker'));

create or replace function public.prevent_vehicle_retire_with_assignment_or_fuel()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  tanker_balance numeric(12,2);
begin
  if old.is_active and not new.is_active then
    if new.assigned_employee_id is not null then
      raise exception 'vehicle must be unassigned before retirement';
    end if;
    if new.vehicle_type = 'tanker' then
      select current_balance into tanker_balance
      from public.fuel_stock_points
      where vehicle_id = new.id;
      if coalesce(tanker_balance, 0) <> 0 then
        raise exception 'tanker vehicle fuel stock must be zero before retirement';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create table public.fuel_suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index fuel_suppliers_name_unique on public.fuel_suppliers (lower(btrim(name)));

create table public.fuel_stock_points (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('company', 'tanker')),
  name text not null check (btrim(name) <> ''),
  vehicle_id uuid unique references public.vehicles(id) on delete restrict,
  capacity_liters numeric(12,2),
  low_stock_threshold_liters numeric(12,2) not null default 0,
  current_balance_liters numeric(12,2) not null default 0,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fuel_stock_points_capacity_positive check (capacity_liters is null or capacity_liters > 0),
  constraint fuel_stock_points_threshold_valid check (low_stock_threshold_liters >= 0 and (capacity_liters is null or low_stock_threshold_liters <= capacity_liters)),
  constraint fuel_stock_points_balance_valid check (current_balance_liters >= 0 and (capacity_liters is null or current_balance_liters <= capacity_liters)),
  constraint fuel_stock_points_capacity_required_when_active check (not is_active or capacity_liters is not null),
  constraint fuel_stock_points_company_without_vehicle check (kind = 'company' and vehicle_id is null or kind = 'tanker' and vehicle_id is not null)
);
create unique index fuel_stock_points_one_company on public.fuel_stock_points (kind) where kind = 'company';
create unique index fuel_stock_points_one_tanker_per_vehicle on public.fuel_stock_points (vehicle_id) where kind = 'tanker';
create index fuel_stock_points_active_idx on public.fuel_stock_points (is_active);

create table public.fuel_stock_movements (
  id uuid primary key default gen_random_uuid(),
  movement_type text not null check (movement_type in ('receipt', 'transfer', 'opening_balance', 'adjustment', 'reversal', 'fueling')),
  status text not null default 'posted' check (status in ('pending', 'posted', 'rejected')),
  quantity_liters numeric(12,2) not null check (quantity_liters > 0),
  submission_id uuid,
  reversal_of uuid references public.fuel_stock_movements(id) on delete restrict,
  reason text,
  created_by uuid references public.profiles(id) on delete restrict,
  approved_by uuid references public.profiles(id) on delete restrict,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fuel_stock_movements_approval_distinct check (approved_by is null or approved_by <> created_by),
  constraint fuel_stock_movements_posted_at_valid check ((status = 'posted') = (posted_at is not null))
);
create unique index fuel_stock_movements_submission_unique on public.fuel_stock_movements (submission_id) where submission_id is not null;
create index fuel_stock_movements_type_posted_idx on public.fuel_stock_movements (movement_type, posted_at desc) where status = 'posted';

create table public.fuel_stock_movement_lines (
  movement_id uuid not null references public.fuel_stock_movements(id) on delete restrict,
  stock_point_id uuid not null references public.fuel_stock_points(id) on delete restrict,
  signed_liters numeric(12,2) not null check (signed_liters <> 0),
  primary key (movement_id, stock_point_id)
);
create index fuel_stock_movement_lines_point_idx on public.fuel_stock_movement_lines (stock_point_id, movement_id);

create table public.fuel_receipts (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null unique references public.fuel_stock_movements(id) on delete restrict,
  supplier_id uuid not null references public.fuel_suppliers(id) on delete restrict,
  document_number text not null check (btrim(document_number) <> ''),
  receipt_date date not null,
  quantity_liters numeric(12,2) not null check (quantity_liters > 0),
  unit_price_baht numeric(12,4) not null check (unit_price_baht >= 0),
  total_baht numeric(14,2) generated always as (round(quantity_liters * unit_price_baht, 2)) stored,
  evidence_path text not null check (btrim(evidence_path) <> ''),
  created_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (supplier_id, document_number)
);
create index fuel_receipts_date_idx on public.fuel_receipts (receipt_date desc);

create table public.fuel_stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  stock_point_id uuid not null references public.fuel_stock_points(id) on delete restrict,
  measured_quantity_liters numeric(12,2) not null check (measured_quantity_liters >= 0),
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  proposed_by uuid not null references public.profiles(id) on delete restrict,
  approved_by uuid references public.profiles(id) on delete restrict,
  movement_id uuid unique references public.fuel_stock_movements(id) on delete restrict,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fuel_stock_adjustments_approval_fields check ((status = 'pending' and approved_by is null and movement_id is null and decided_at is null) or (status <> 'pending' and approved_by is not null and movement_id is not null and decided_at is not null)),
  constraint fuel_stock_adjustments_approver_distinct check (approved_by is null or approved_by <> proposed_by)
);
create index fuel_stock_adjustments_status_idx on public.fuel_stock_adjustments (status, created_at);

create table public.fuelings (
  id uuid primary key default gen_random_uuid(),
  movement_id uuid not null unique references public.fuel_stock_movements(id) on delete restrict,
  submission_id uuid not null unique,
  employee_id uuid not null references public.people(id) on delete restrict,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  stock_point_id uuid not null references public.fuel_stock_points(id) on delete restrict,
  employee_name_snapshot text not null,
  vehicle_license_plate_snapshot text not null,
  quantity_liters numeric(12,2) not null check (quantity_liters > 0),
  evidence_path text not null check (btrim(evidence_path) <> ''),
  location_lat numeric(9,6),
  location_lng numeric(9,6),
  server_recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint fuelings_location_pair check ((location_lat is null and location_lng is null) or (location_lat between -90 and 90 and location_lng between -180 and 180))
);
create index fuelings_employee_time_idx on public.fuelings (employee_id, server_recorded_at desc);
create index fuelings_vehicle_time_idx on public.fuelings (vehicle_id, server_recorded_at desc);
create index fuelings_point_time_idx on public.fuelings (stock_point_id, server_recorded_at desc);

create table public.fueling_correction_requests (
  id uuid primary key default gen_random_uuid(),
  fueling_id uuid not null references public.fuelings(id) on delete restrict,
  requested_by uuid not null references public.people(id) on delete restrict,
  requested_quantity_liters numeric(12,2) not null check (requested_quantity_liters > 0),
  requested_stock_point_id uuid not null references public.fuel_stock_points(id) on delete restrict,
  reason text not null check (btrim(reason) <> ''),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references public.profiles(id) on delete restrict,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint fueling_correction_decision_fields check ((status = 'pending' and decided_by is null and decided_at is null) or (status <> 'pending' and decided_by is not null and decided_at is not null)),
  constraint fueling_correction_one_pending unique (fueling_id, status)
);
create index fueling_correction_requests_status_idx on public.fueling_correction_requests (status, created_at);

create or replace function public.create_tanker_stock_point()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.vehicle_type = 'tanker' then
    insert into public.fuel_stock_points (kind, name, vehicle_id)
    values ('tanker', 'ถังน้ำมันรถ ' || new.license_plate, new.id)
    on conflict (vehicle_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists vehicles_create_tanker_stock_point on public.vehicles;
create trigger vehicles_create_tanker_stock_point
after insert or update of vehicle_type on public.vehicles
for each row execute function public.create_tanker_stock_point();

drop trigger if exists vehicles_prevent_invalid_retirement on public.vehicles;
create trigger vehicles_prevent_invalid_retirement
before update of is_active, assigned_employee_id on public.vehicles
for each row execute function public.prevent_vehicle_retire_with_assignment_or_fuel();

alter table public.fuel_suppliers enable row level security;
alter table public.fuel_stock_points enable row level security;
alter table public.fuel_stock_movements enable row level security;
alter table public.fuel_stock_movement_lines enable row level security;
alter table public.fuelings enable row level security;
alter table public.fueling_correction_requests enable row level security;
alter table public.fuel_receipts enable row level security;
alter table public.fuel_stock_adjustments enable row level security;

create policy fuel_suppliers_select on public.fuel_suppliers for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'read' and granted));
create policy fuel_suppliers_insert on public.fuel_suppliers for insert to authenticated
with check (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'create' and granted));
create policy fuel_suppliers_update on public.fuel_suppliers for update to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'update' and granted))
with check (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'update' and granted));
create policy fuel_suppliers_delete on public.fuel_suppliers for delete to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'delete' and granted));
create policy fuel_stock_points_access on public.fuel_stock_points for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'read' and granted));
create policy fuel_stock_movements_access on public.fuel_stock_movements for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource in ('fuel_stock', 'fuel_records') and action = 'read' and granted));
create policy fuel_stock_movement_lines_access on public.fuel_stock_movement_lines for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource in ('fuel_stock', 'fuel_records') and action = 'read' and granted));
create policy fuelings_access on public.fuelings for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_records' and action = 'read' and granted));
create policy fueling_correction_requests_access on public.fueling_correction_requests for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_records' and action = 'read' and granted));
create policy fuel_receipts_access on public.fuel_receipts for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource in ('fuel_stock', 'fuel_records') and action = 'read' and granted));
create policy fuel_stock_adjustments_access on public.fuel_stock_adjustments for select to authenticated
using (public.is_owner() or exists (select 1 from public.permission_grants where admin_id = auth.uid() and resource = 'fuel_stock' and action = 'read' and granted));

create policy fuel_active_account_guard on public.fuel_suppliers as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_points_active_account_guard on public.fuel_stock_points as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_movements_active_account_guard on public.fuel_stock_movements as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_lines_active_account_guard on public.fuel_stock_movement_lines as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuelings_active_account_guard on public.fuelings as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fueling_corrections_active_account_guard on public.fueling_correction_requests as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_receipts_active_account_guard on public.fuel_receipts as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());
create policy fuel_adjustments_active_account_guard on public.fuel_stock_adjustments as restrictive for all to authenticated
using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready());

alter table public.fuelings
  alter column evidence_path set not null,
  alter column location_lat set not null,
  alter column location_lng set not null;

create or replace function public.post_fueling(
  p_submission_id uuid,
  p_employee_id uuid,
  p_vehicle_id uuid,
  p_stock_point_id uuid,
  p_quantity_liters numeric,
  p_evidence_path text,
  p_location_lat numeric,
  p_location_lng numeric
)
returns public.fuelings
language plpgsql
set search_path = public
as $$
declare
  point_row public.fuel_stock_points%rowtype;
  vehicle_row public.vehicles%rowtype;
  person_name text;
  movement_id uuid;
  result_row public.fuelings%rowtype;
begin
  if p_quantity_liters is null or p_quantity_liters <= 0 or p_quantity_liters <> round(p_quantity_liters, 2) then
    raise exception 'quantity must be positive and use at most two decimal places';
  end if;
  if p_submission_id is null or p_evidence_path is null or btrim(p_evidence_path) = '' then
    raise exception 'submission id and evidence are required';
  end if;
  if p_location_lat is null or p_location_lat not between -90 and 90 or p_location_lng is null or p_location_lng not between -180 and 180 then
    raise exception 'valid GPS coordinates are required';
  end if;

  select * into result_row from public.fuelings where submission_id = p_submission_id;
  if found then return result_row; end if;

  select v.* into vehicle_row
  from public.vehicles v
  where v.id = p_vehicle_id and v.is_active and v.assigned_employee_id = p_employee_id;
  if not found then raise exception 'employee may only fuel their active assigned vehicle'; end if;

  if not exists (
    select 1 from public.employments e
    where e.person_id = p_employee_id and e.status in ('probation', 'active')
  ) then
    raise exception 'employee is not eligible to fuel';
  end if;

  select * into point_row
  from public.fuel_stock_points
  where id = p_stock_point_id and is_active
  for update;
  if not found then raise exception 'fuel stock point is inactive or missing'; end if;
  if point_row.current_balance_liters < p_quantity_liters then
    raise exception 'insufficient fuel stock';
  end if;

  select concat_ws(' ', p.first_name, p.last_name) into person_name
  from public.people p where p.id = p_employee_id;
  if person_name is null or btrim(person_name) = '' then raise exception 'employee is missing'; end if;

  begin
    insert into public.fuel_stock_movements (movement_type, status, quantity_liters, submission_id, posted_at)
    values ('fueling', 'posted', p_quantity_liters, p_submission_id, now())
    returning id into movement_id;
    insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters)
    values (movement_id, p_stock_point_id, -p_quantity_liters);
    update public.fuel_stock_points
    set current_balance_liters = current_balance_liters - p_quantity_liters, updated_at = now()
    where id = p_stock_point_id;
    insert into public.fuelings (movement_id, submission_id, employee_id, vehicle_id, stock_point_id, employee_name_snapshot, vehicle_license_plate_snapshot, quantity_liters, evidence_path, location_lat, location_lng)
    values (movement_id, p_submission_id, p_employee_id, p_vehicle_id, p_stock_point_id, person_name, vehicle_row.license_plate, p_quantity_liters, btrim(p_evidence_path), p_location_lat, p_location_lng)
    returning * into result_row;
    return result_row;
  exception when unique_violation then
    select * into result_row from public.fuelings where submission_id = p_submission_id;
    if found then return result_row; end if;
    raise;
  end;
end;
$$;

create or replace function public.post_fuel_transfer(
  p_source_stock_point_id uuid,
  p_destination_stock_point_id uuid,
  p_quantity_liters numeric,
  p_created_by uuid,
  p_submission_id uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  source_row public.fuel_stock_points%rowtype;
  destination_row public.fuel_stock_points%rowtype;
  movement_id uuid;
begin
  if p_source_stock_point_id = p_destination_stock_point_id or p_quantity_liters is null or p_quantity_liters <= 0 or p_quantity_liters <> round(p_quantity_liters, 2) then
    raise exception 'invalid transfer';
  end if;
  perform 1 from public.fuel_stock_points
  where id in (p_source_stock_point_id, p_destination_stock_point_id)
  order by id
  for update;
  select * into source_row from public.fuel_stock_points where id = p_source_stock_point_id and is_active;
  select * into destination_row from public.fuel_stock_points where id = p_destination_stock_point_id and is_active;
  if source_row.id is null or destination_row.id is null or not source_row.is_active or not destination_row.is_active then
    raise exception 'transfer points are inactive or missing';
  end if;
  if source_row.kind = 'tanker' and destination_row.kind = 'tanker' then
    raise exception 'direct tanker-to-tanker transfer is not allowed';
  end if;
  if source_row.current_balance_liters < p_quantity_liters then raise exception 'insufficient fuel stock'; end if;
  if destination_row.current_balance_liters + p_quantity_liters > destination_row.capacity_liters then raise exception 'destination capacity exceeded'; end if;
  insert into public.fuel_stock_movements (movement_type, status, quantity_liters, submission_id, created_by, posted_at)
  values ('transfer', 'posted', p_quantity_liters, p_submission_id, p_created_by, now())
  returning id into movement_id;
  insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters)
  values (movement_id, p_source_stock_point_id, -p_quantity_liters), (movement_id, p_destination_stock_point_id, p_quantity_liters);
  update public.fuel_stock_points set current_balance_liters = current_balance_liters - p_quantity_liters, updated_at = now() where id = p_source_stock_point_id;
  update public.fuel_stock_points set current_balance_liters = current_balance_liters + p_quantity_liters, updated_at = now() where id = p_destination_stock_point_id;
  return movement_id;
end;
$$;

create or replace function public.post_fuel_receipt(
  p_supplier_id uuid,
  p_document_number text,
  p_receipt_date date,
  p_quantity_liters numeric,
  p_unit_price_baht numeric,
  p_evidence_path text,
  p_created_by uuid
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  company_point public.fuel_stock_points%rowtype;
  movement_id uuid;
begin
  if p_quantity_liters is null or p_quantity_liters <= 0 or p_quantity_liters <> round(p_quantity_liters, 2) or p_unit_price_baht is null or p_unit_price_baht < 0 or p_unit_price_baht <> round(p_unit_price_baht, 4) then
    raise exception 'invalid receipt quantity or price';
  end if;
  if p_supplier_id is null or p_document_number is null or btrim(p_document_number) = '' or p_receipt_date is null or p_evidence_path is null or btrim(p_evidence_path) = '' then
    raise exception 'supplier, document, date, and evidence are required';
  end if;
  select * into company_point from public.fuel_stock_points where kind = 'company' and is_active for update;
  if not found then raise exception 'company fuel stock point is not configured'; end if;
  if not exists (select 1 from public.fuel_suppliers where id = p_supplier_id and is_active) then
    raise exception 'fuel supplier is inactive or missing';
  end if;
  if company_point.current_balance_liters + p_quantity_liters > company_point.capacity_liters then raise exception 'company stock capacity exceeded'; end if;
  insert into public.fuel_stock_movements (movement_type, status, quantity_liters, created_by, posted_at)
  values ('receipt', 'posted', p_quantity_liters, p_created_by, now()) returning id into movement_id;
  insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters)
  values (movement_id, company_point.id, p_quantity_liters);
  update public.fuel_stock_points set current_balance_liters = current_balance_liters + p_quantity_liters, updated_at = now() where id = company_point.id;
  insert into public.fuel_receipts (movement_id, supplier_id, document_number, receipt_date, quantity_liters, unit_price_baht, evidence_path, created_by)
  values (movement_id, p_supplier_id, btrim(p_document_number), p_receipt_date, p_quantity_liters, p_unit_price_baht, btrim(p_evidence_path), p_created_by);
  return movement_id;
exception when unique_violation then
  raise exception 'supplier document number has already been received';
end;
$$;

create or replace function public.propose_fuel_stock_adjustment(
  p_stock_point_id uuid,
  p_measured_quantity_liters numeric,
  p_reason text,
  p_proposed_by uuid
)
returns uuid
language plpgsql
set search_path = public
as $$
declare adjustment_id uuid;
begin
  if p_measured_quantity_liters is null or p_measured_quantity_liters < 0 or p_measured_quantity_liters <> round(p_measured_quantity_liters, 2) or p_reason is null or btrim(p_reason) = '' then
    raise exception 'invalid adjustment';
  end if;
  if not exists (select 1 from public.fuel_stock_points where id = p_stock_point_id and is_active) then raise exception 'fuel stock point is inactive or missing'; end if;
  insert into public.fuel_stock_adjustments (stock_point_id, measured_quantity_liters, reason, proposed_by)
  values (p_stock_point_id, p_measured_quantity_liters, btrim(p_reason), p_proposed_by)
  returning id into adjustment_id;
  return adjustment_id;
end;
$$;

create or replace function public.approve_fuel_stock_adjustment(
  p_adjustment_id uuid,
  p_approved_by uuid
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  adjustment_row public.fuel_stock_adjustments%rowtype;
  point_row public.fuel_stock_points%rowtype;
  delta numeric(12,2);
  v_movement_id uuid;
begin
  select * into adjustment_row from public.fuel_stock_adjustments where id = p_adjustment_id and status = 'pending' for update;
  if not found then raise exception 'pending stock adjustment not found'; end if;
  if p_approved_by is null or p_approved_by = adjustment_row.proposed_by then raise exception 'adjustment requires a different approver'; end if;
  select * into point_row from public.fuel_stock_points where id = adjustment_row.stock_point_id and is_active for update;
  if not found then raise exception 'fuel stock point is inactive or missing'; end if;
  delta := adjustment_row.measured_quantity_liters - point_row.current_balance_liters;
  if delta = 0 then raise exception 'adjustment has no stock difference'; end if;
  if point_row.current_balance_liters + delta < 0 or point_row.current_balance_liters + delta > point_row.capacity_liters then raise exception 'adjustment would violate stock bounds'; end if;
  insert into public.fuel_stock_movements (movement_type, status, quantity_liters, reason, created_by, approved_by, posted_at)
  values ('adjustment', 'posted', abs(delta), adjustment_row.reason, adjustment_row.proposed_by, p_approved_by, now()) returning id into v_movement_id;
  insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters) values (v_movement_id, point_row.id, delta);
  update public.fuel_stock_points set current_balance_liters = adjustment_row.measured_quantity_liters, updated_at = now() where id = point_row.id;
  update public.fuel_stock_adjustments set status = 'approved', approved_by = p_approved_by, movement_id = v_movement_id, decided_at = now() where id = p_adjustment_id;
  return v_movement_id;
end;
$$;

revoke all on function public.post_fueling(uuid, uuid, uuid, uuid, numeric, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.post_fuel_transfer(uuid, uuid, numeric, uuid, uuid) from public, anon, authenticated;
revoke all on function public.post_fuel_receipt(uuid, text, date, numeric, numeric, text, uuid) from public, anon, authenticated;
revoke all on function public.propose_fuel_stock_adjustment(uuid, numeric, text, uuid) from public, anon, authenticated;
revoke all on function public.approve_fuel_stock_adjustment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.post_fueling(uuid, uuid, uuid, uuid, numeric, text, numeric, numeric) to service_role;
grant execute on function public.post_fuel_transfer(uuid, uuid, numeric, uuid, uuid) to service_role;
grant execute on function public.post_fuel_receipt(uuid, text, date, numeric, numeric, text, uuid) to service_role;
grant execute on function public.propose_fuel_stock_adjustment(uuid, numeric, text, uuid) to service_role;
grant execute on function public.approve_fuel_stock_adjustment(uuid, uuid) to service_role;

create or replace function public.approve_fueling_correction(p_correction_id uuid, p_approved_by uuid)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  request_row public.fueling_correction_requests%rowtype;
  original public.fuelings%rowtype;
  old_point public.fuel_stock_points%rowtype;
  new_point public.fuel_stock_points%rowtype;
  movement_id uuid;
  old_delta numeric(12,2);
  new_delta numeric(12,2);
begin
  select * into request_row from public.fueling_correction_requests where id = p_correction_id and status = 'pending' for update;
  if not found or p_approved_by is null then raise exception 'pending fueling correction not found'; end if;
  select * into original from public.fuelings where id = request_row.fueling_id for update;
  if original.employee_id <> request_row.requested_by then raise exception 'correction requester mismatch'; end if;
  if p_approved_by = request_row.requested_by then raise exception 'correction requires a different approver'; end if;
  select * into old_point from public.fuel_stock_points where id = original.stock_point_id and is_active for update;
  select * into new_point from public.fuel_stock_points where id = request_row.requested_stock_point_id and is_active for update;
  if old_point.id is null or new_point.id is null then raise exception 'correction stock point is inactive or missing'; end if;
  old_delta := original.quantity_liters;
  new_delta := -request_row.requested_quantity_liters;
  if old_point.id = new_point.id and old_delta + new_delta = 0 then raise exception 'correction has no stock difference'; end if;
  if old_point.id = new_point.id then
    if old_point.current_balance_liters + old_delta + new_delta < 0 or old_point.current_balance_liters + old_delta + new_delta > old_point.capacity_liters then raise exception 'correction would violate stock bounds'; end if;
  else
    if old_point.current_balance_liters + old_delta > old_point.capacity_liters or new_point.current_balance_liters + new_delta < 0 then raise exception 'correction would violate stock bounds'; end if;
  end if;
  insert into public.fuel_stock_movements (movement_type, status, quantity_liters, reason, created_by, approved_by, posted_at)
  values ('reversal', 'posted', original.quantity_liters, 'ย้อนรายการเติม ' || original.id::text || ': ' || request_row.reason, request_row.requested_by, p_approved_by, now()) returning id into movement_id;
  if old_point.id = new_point.id then
    insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters) values (movement_id, old_point.id, old_delta + new_delta);
  else
    insert into public.fuel_stock_movement_lines (movement_id, stock_point_id, signed_liters) values (movement_id, old_point.id, old_delta), (movement_id, new_point.id, new_delta);
  end if;
  update public.fuel_stock_points set current_balance_liters = current_balance_liters + old_delta + case when id = new_point.id then new_delta else 0 end, updated_at = now() where id = old_point.id;
  if old_point.id <> new_point.id then update public.fuel_stock_points set current_balance_liters = current_balance_liters + new_delta, updated_at = now() where id = new_point.id; end if;
  insert into public.fuelings (movement_id, submission_id, employee_id, vehicle_id, stock_point_id, employee_name_snapshot, vehicle_license_plate_snapshot, quantity_liters, evidence_path, location_lat, location_lng, server_recorded_at)
  values (movement_id, gen_random_uuid(), original.employee_id, original.vehicle_id, request_row.requested_stock_point_id, original.employee_name_snapshot, original.vehicle_license_plate_snapshot, request_row.requested_quantity_liters, original.evidence_path, original.location_lat, original.location_lng, original.server_recorded_at);
  update public.fueling_correction_requests set status = 'approved', decided_by = p_approved_by, decided_at = now() where id = p_correction_id;
  return movement_id;
end;
$$;
revoke all on function public.approve_fueling_correction(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_fueling_correction(uuid, uuid) to service_role;

insert into public.permission_preset_grants (preset_id, resource, action, granted)
select 2, resource, action, true
from unnest(array['fuel_stock', 'fuel_records']) as resource
cross join unnest(array['create', 'read', 'update', 'delete']) as action
on conflict (preset_id, resource, action) do update set granted = excluded.granted;

insert into public.permission_preset_grants (preset_id, resource, action, granted) values
  (1, 'fuel_stock', 'read', true),
  (1, 'fuel_records', 'read', true),
  (3, 'fuel_records', 'read', true)
on conflict (preset_id, resource, action) do update set granted = excluded.granted;

notify pgrst, 'reload schema';
