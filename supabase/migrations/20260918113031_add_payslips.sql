-- Payslips (Employee App API, emp-app ticket 06): an Admin uploads one PDF
-- per Employee per pay period; the Employee views/downloads their own,
-- read-only, via a signed URL — no payroll calculation happens here.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payslips', 'payslips', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  pay_period date not null,
  file_path text not null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, pay_period)
);
create index payslips_person_id_idx on public.payslips (person_id);

alter table public.payslips enable row level security;

-- Same two-layer pattern as lib/employees.ts: gated on the existing
-- `employees` permission resource (a Payslip is Employee data, uploaded
-- from the Employee edit dialog, not a separate admin screen). Employees
-- never read this through RLS — the Employee App API always uses the
-- service-role client, keyed by the verified `person_id` from their
-- Employee App Access Token (ADR-0004/0009).
create policy payslips_select on public.payslips for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'read' and granted
));
create policy payslips_write on public.payslips for all to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'employees' and action = 'update' and granted
));

create policy payslips_active_account_guard on public.payslips as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
