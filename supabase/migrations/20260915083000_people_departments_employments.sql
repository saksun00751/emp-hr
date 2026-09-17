-- Core HR domain: a Person can have multiple Employments over time.
-- Keep stable English status values in the database; Thai labels belong in
-- the UI/import layer.

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments'));

create table if not exists public.people (
  id uuid primary key default gen_random_uuid(),
  prefix text,
  first_name text not null,
  last_name text not null,
  nickname text,
  personal_email text,
  personal_phone text,
  address_detail text,
  address_tambon text,
  address_amphoe text,
  address_province text,
  address_postal_code text,
  date_of_birth date,
  nationality text,
  identity_document_type text check (identity_document_type in ('thai_id', 'passport')),
  identity_document_ciphertext text,
  identity_document_hash text,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists people_identity_document_hash_key
  on public.people (identity_document_hash)
  where identity_document_hash is not null;

create table if not exists public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  name text not null,
  relationship text,
  phone text not null,
  email text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists emergency_contacts_one_primary
  on public.emergency_contacts (person_id)
  where is_primary = true;
create index if not exists emergency_contacts_person_id_idx
  on public.emergency_contacts (person_id);

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists departments_name_lower_key
  on public.departments (lower(name));

create sequence if not exists public.employee_code_seq;

create table if not exists public.employments (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete restrict,
  employee_code text not null unique,
  department_id uuid references public.departments(id) on delete restrict,
  position text not null,
  start_date date not null,
  probation_end_date date,
  status text not null default 'probation'
    check (status in ('probation', 'active', 'suspended', 'terminated')),
  effective_date date,
  status_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employments_person_id_idx on public.employments(person_id);
create index if not exists employments_department_id_idx on public.employments(department_id);
create index if not exists employments_status_idx on public.employments(status);

create or replace function public.assign_employee_code()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.employee_code is null or btrim(new.employee_code) = '' then
    new.employee_code := 'VSC-' || lpad(nextval('public.employee_code_seq')::text, 3, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists employments_assign_employee_code on public.employments;
create trigger employments_assign_employee_code
before insert on public.employments
for each row execute function public.assign_employee_code();

alter table public.people enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.departments enable row level security;
alter table public.employments enable row level security;

-- Employees permission covers Person, Employment and emergency-contact data.
create policy people_select on public.people for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees'
    and action = 'read'
    and granted
));
create policy people_insert on public.people for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'create' and granted
));
create policy people_update on public.people for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'update' and granted
));
create policy people_delete on public.people for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'delete' and granted
));

create policy emergency_contacts_access on public.emergency_contacts for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'read' and granted
))
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'update' and granted
));

create policy departments_access on public.departments for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'departments' and action = 'read' and granted
))
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'departments' and action in ('create', 'update') and granted
));

create policy employments_access on public.employments for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'read' and granted
))
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action in ('create', 'update') and granted
));

create policy people_active_account_guard on public.people as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy emergency_contacts_active_account_guard on public.emergency_contacts as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy departments_active_account_guard on public.departments as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy employments_active_account_guard on public.employments as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
