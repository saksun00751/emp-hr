-- Repairs (แจ้งซ่อม): Admin-managed Repair Types and Employee-submitted Repair
-- Requests from the Employee App. Same posture as leave (20260918095030_add_leave.sql):
-- admins go through lib/repairs*.ts (requirePermission first, RLS as the second
-- gate, on the new `repairs` permission-matrix resource); the Employee App API
-- always uses the service-role client keyed by the token's person_id.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('repair-photos', 'repair-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs'));

alter table public.permission_preset_grants
  drop constraint if exists permission_preset_grants_resource_check;
alter table public.permission_preset_grants
  add constraint permission_preset_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs'));

create table public.repair_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  -- When true the Employee App asks for a company Vehicle instead of a free-text item.
  requires_vehicle boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index repair_types_name_lower_key on public.repair_types (lower(name));

insert into public.repair_types (name, requires_vehicle, sort_order) values
  ('รถประจำตัว', true, 10),
  ('เครื่องจักร', false, 20),
  ('อุปกรณ์', false, 30),
  ('อื่นๆ', false, 40);

create table public.repair_requests (
  id uuid primary key default gen_random_uuid(),
  -- Human-facing ticket number ("#214").
  request_no bigint generated always as identity,
  person_id uuid not null references public.people(id) on delete restrict,
  repair_type_id uuid not null references public.repair_types(id) on delete restrict,
  vehicle_id uuid references public.vehicles(id) on delete restrict,
  item_name text not null check (btrim(item_name) <> ''),
  urgency text not null default 'normal' check (urgency in ('normal', 'urgent', 'stop_work')),
  description text not null check (btrim(description) <> ''),
  worksite_id uuid references public.worksites(id) on delete set null,
  latitude double precision,
  longitude double precision,
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 6),
  status text not null default 'reported'
    check (status in ('reported', 'accepted', 'in_progress', 'done', 'cancelled')),
  assigned_to text,
  expected_date date,
  cost numeric(12, 2) check (cost is null or cost >= 0),
  resolution_note text,
  cancel_reason text,
  client_request_id uuid,
  accepted_at timestamptz,
  started_at timestamptz,
  done_at timestamptz,
  cancelled_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index repair_requests_request_no_key on public.repair_requests (request_no);
create unique index repair_requests_client_request_key on public.repair_requests (person_id, client_request_id)
  where client_request_id is not null;
create index repair_requests_person_id_idx on public.repair_requests (person_id, created_at desc);
create index repair_requests_status_idx on public.repair_requests (status);

alter table public.repair_types enable row level security;
alter table public.repair_requests enable row level security;

create policy repair_types_select on public.repair_types for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'read' and granted
));
create policy repair_types_insert on public.repair_types for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'create' and granted
));
create policy repair_types_update on public.repair_types for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'update' and granted
));
create policy repair_types_delete on public.repair_types for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'delete' and granted
));

create policy repair_requests_select on public.repair_requests for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'read' and granted
));
create policy repair_requests_update on public.repair_requests for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'repairs' and action = 'update' and granted
));

create policy repair_types_active_account_guard on public.repair_types as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy repair_requests_active_account_guard on public.repair_requests as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
