-- Expenses (เบิกค่าใช้จ่าย): admin-managed Expense Categories and Employee-submitted
-- Expense Claims from the Employee App. Reimbursement only — there are no advances:
-- the Employee has already paid and asks the company to approve and refund it,
-- with at least one receipt photo. Same posture as repairs
-- (20260926090000_add_repairs.sql): admins go through lib/expenses*.ts
-- (requirePermission first, RLS as the second gate, on the new `expenses`
-- permission-matrix resource); the Employee App API always uses the
-- service-role client keyed by the token's person_id.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-photos', 'expense-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs', 'expenses'));

alter table public.permission_preset_grants
  drop constraint if exists permission_preset_grants_resource_check;
alter table public.permission_preset_grants
  add constraint permission_preset_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites', 'fuel_stock', 'fuel_records', 'leave', 'repairs', 'expenses'));

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index expense_categories_name_lower_key on public.expense_categories (lower(name));

create table public.expense_claims (
  id uuid primary key default gen_random_uuid(),
  -- Human-facing document number ("#214").
  claim_no bigint generated always as identity,
  person_id uuid not null references public.people(id) on delete restrict,
  category_id uuid not null references public.expense_categories(id) on delete restrict,
  expense_date date not null default ((now() at time zone 'Asia/Bangkok')::date),
  amount numeric(12, 2) not null check (amount > 0),
  description text not null check (btrim(description) <> ''),
  -- At least one receipt / evidence photo is required.
  photo_paths text[] not null check (cardinality(photo_paths) between 1 and 6),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decision_note text,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  cancelled_at timestamptz,
  client_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index expense_claims_claim_no_key on public.expense_claims (claim_no);
create unique index expense_claims_client_request_key on public.expense_claims (person_id, client_request_id)
  where client_request_id is not null;
create index expense_claims_person_id_idx on public.expense_claims (person_id, created_at desc);
create index expense_claims_status_idx on public.expense_claims (status);

alter table public.expense_categories enable row level security;
alter table public.expense_claims enable row level security;

create policy expense_categories_select on public.expense_categories for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'read' and granted
));
create policy expense_categories_insert on public.expense_categories for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'create' and granted
));
create policy expense_categories_update on public.expense_categories for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'update' and granted
));
create policy expense_categories_delete on public.expense_categories for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'delete' and granted
));

create policy expense_claims_select on public.expense_claims for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'read' and granted
));
create policy expense_claims_update on public.expense_claims for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'expenses' and action = 'update' and granted
));

create policy expense_categories_active_account_guard on public.expense_categories as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
create policy expense_claims_active_account_guard on public.expense_claims as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
