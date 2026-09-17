-- Company Vehicles (CONTEXT.md: Vehicle, Vehicle Assignment; ADR-0005): a
-- new standalone permission-matrix resource, independent from Employees and
-- Departments. Assignment is a pointer on the Vehicle itself
-- (`assigned_employee_id`), not on the Employee — see ADR-0005 for why, and
-- for why no assignment-history table exists.

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles'));

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  brand text not null check (btrim(brand) <> ''),
  model text not null check (btrim(model) <> ''),
  license_plate text not null check (btrim(license_plate) <> ''),
  vehicle_type text not null
    check (vehicle_type in ('sedan', 'pickup', 'van', 'motorcycle')),
  tax_expiry_date date,
  insurance_expiry_date date,
  is_active boolean not null default true,
  assigned_employee_id uuid references public.people(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Unique only among active Vehicles: a retired Vehicle's plate isn't locked
-- forever (mirrors people_app_username_key's anonymized-row carve-out).
create unique index vehicles_license_plate_key
  on public.vehicles (lower(license_plate))
  where is_active;

-- At most one Vehicle per Employee at any given time (Q2/Q7 of the grill).
create unique index vehicles_assigned_employee_id_key
  on public.vehicles (assigned_employee_id)
  where assigned_employee_id is not null;

create index vehicles_assigned_employee_id_idx on public.vehicles (assigned_employee_id);

alter table public.vehicles enable row level security;

create policy vehicles_select on public.vehicles for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'vehicles' and action = 'read' and granted
));
create policy vehicles_insert on public.vehicles for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'vehicles' and action = 'create' and granted
));
create policy vehicles_update on public.vehicles for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted
));
create policy vehicles_delete on public.vehicles for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'vehicles' and action = 'delete' and granted
));

create policy vehicles_active_account_guard on public.vehicles as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
