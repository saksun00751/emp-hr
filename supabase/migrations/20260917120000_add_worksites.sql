-- Worksites (CONTEXT.md: Worksite; grill 2026-09-17): a new standalone
-- permission-matrix resource, independent from Employees/Departments/
-- Vehicles. Config-only — this system stores name, parsed lat/lng, radius,
-- and the enforce_radius toggle for a future External App to consume;
-- check-in/out itself is out of scope here (see CONTEXT.md decisions log).

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites'));

create table public.worksites (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  google_maps_url text not null check (btrim(google_maps_url) <> ''),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_meters integer not null check (radius_meters between 10 and 5000),
  enforce_radius boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.worksites enable row level security;

create policy worksites_select on public.worksites for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'read' and granted
));
create policy worksites_insert on public.worksites for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'create' and granted
));
create policy worksites_update on public.worksites for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'update' and granted
));
create policy worksites_delete on public.worksites for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'delete' and granted
));

create policy worksites_active_account_guard on public.worksites as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
