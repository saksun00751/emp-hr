-- Ticket 07: Employee CRUD with permission enforcement.
--
-- `public.employees` is a plain HR data record (CONTEXT.md: "A data record
-- managed (CRUD) by Owners/Admins... Has no login/account of its own
-- here"). Core details only, per the ticket's own "keep it simple, this
-- isn't the focus of the ticket" note: name, position, and a few optional
-- contact/HR fields.
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  position text not null,
  email text,
  phone text,
  start_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ticket 04 left this FK for us to add once the Employee table exists (see
-- its migration's comment, 20260915055141_owner_manages_admins.sql). Admin
-- <-> Employee link is optional on the Admin side; on delete we null the
-- link out rather than blocking the delete or cascading it, since an
-- Admin/Owner account should survive the departure of the Employee record
-- it happened to be linked to (the spec flags "blocked or nulled out" as
-- an implementation-detail choice for this ticket).
alter table public.profiles
  add constraint profiles_employee_id_fkey
  foreign key (employee_id) references public.employees (id)
  on delete set null;

alter table public.employees enable row level security;

-- RLS design: unlike `profiles`/`permission_grants` (Owner-exclusive
-- resources with a fixed, hard-coded gate), Employees is the first
-- resource actually gated *by* the permission matrix itself (spec's
-- "Permission enforcement point": "every service-layer function... checks
-- the permission matrix first, and RLS policies on the underlying tables
-- enforce the same rule as a second layer"). So each policy here checks
-- `public.is_owner()` (full access, as always) OR an `exists` lookup
-- against the caller's own `permission_grants` row for the matching
-- action — mirroring the matrix precisely, rather than re-deriving a
-- coarser role-based rule that could drift from what `canPerform` in
-- lib/permissions.ts decides. This is what makes a raw/direct query
-- issued on `employees` (bypassing lib/employees.ts entirely) subject to
-- the exact same allow/deny decision as the service layer, per this
-- ticket's "denial happens both via service-layer AND via RLS" acceptance
-- criterion.
create policy "employees_select" on public.employees
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'employees'
        and action = 'read'
        and granted = true
    )
  );

create policy "employees_insert" on public.employees
  for insert
  to authenticated
  with check (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'employees'
        and action = 'create'
        and granted = true
    )
  );

create policy "employees_update" on public.employees
  for update
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'employees'
        and action = 'update'
        and granted = true
    )
  )
  with check (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'employees'
        and action = 'update'
        and granted = true
    )
  );

create policy "employees_delete" on public.employees
  for delete
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'employees'
        and action = 'delete'
        and granted = true
    )
  );
