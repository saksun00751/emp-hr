-- Ticket 05: Permission matrix schema + RLS.
--
-- `permission_grants` is keyed by (admin_id, resource, action) -> a
-- boolean grant, per CONTEXT.md's "Permission Matrix" definition ("The set
-- of grants an Owner assigns to a given Admin, expressed per resource x
-- per CRUD action") and the spec's "Permission matrix" Implementation
-- Decision. Resources and actions are fixed, closed sets for this spec
-- (Employees, Website Content, Company Settings; Create/Read/Update/
-- Delete), enforced with CHECK constraints rather than separate lookup
-- tables since neither set is expected to grow within this build.
--
-- Row absence means "not granted" (false) by design -- see
-- lib/permissions.ts's `hasPermission`, which treats a missing row
-- identically to an explicit `granted = false` row. This is what lets a
-- freshly created Admin (ticket 04, zero rows here on creation -- nothing
-- in this migration or in `createAdmin` seeds default-false rows) render
-- correctly as "all denied" in the Owner's matrix UI with no backfill
-- step, per this ticket's own acceptance criterion.
--
-- Owners are never rows in this table (CONTEXT.md: "Owners are not
-- subject to the permission matrix; they always have full CRUD
-- everywhere"). There is no FK-level way to constrain a *sibling column's*
-- value (`profiles.role`) on the referenced row, so "admin_id must be a
-- role = 'admin' profile" is enforced only via the RLS policies' `exists`
-- checks below, not a table constraint here.
create table if not exists public.permission_grants (
  admin_id uuid not null references public.profiles (id) on delete cascade,
  resource text not null check (resource in ('employees', 'website_content', 'company_settings')),
  action text not null check (action in ('create', 'read', 'update', 'delete')),
  granted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (admin_id, resource, action)
);

alter table public.permission_grants enable row level security;

-- Owner-exclusive, per CONTEXT.md's Permission Matrix definition and this
-- ticket's acceptance criterion ("An Admin ... attempting to view or edit
-- the permission matrix ... is denied ... via RLS"). Reuses
-- `public.is_owner()`, the security-definer helper introduced in ticket
-- 04's migration (20260915055141_owner_manages_admins.sql), which checks
-- "is auth.uid() a role = 'owner' profiles row?" without recursing into
-- `profiles`' own RLS.
--
-- Insert/update policies additionally require `admin_id` to reference a
-- `role = 'admin'` profiles row (both on the existing row via USING, and
-- the attempted new/changed row via WITH CHECK), so an Owner's session can
-- never create or repoint a permission-matrix row onto another Owner (or a
-- nonexistent profile) -- consistent with "Owners are never rows in this
-- table."
--
-- No policy grants any access at all to a non-Owner `authenticated`
-- session: an Admin's own session (or an attacker issuing a raw query on
-- this table directly, bypassing lib/permissions.ts entirely) satisfies
-- none of `is_owner()`, so every select/insert/update/delete from an Admin
-- returns zero rows / persists nothing -- see
-- tests/integration/permissions.test.ts for the paired proof.
create policy "permission_grants_owner_select" on public.permission_grants
  for select
  to authenticated
  using (public.is_owner());

create policy "permission_grants_owner_insert" on public.permission_grants
  for insert
  to authenticated
  with check (
    public.is_owner()
    and exists (
      select 1 from public.profiles
      where id = admin_id and role = 'admin'
    )
  );

create policy "permission_grants_owner_update" on public.permission_grants
  for update
  to authenticated
  using (public.is_owner())
  with check (
    public.is_owner()
    and exists (
      select 1 from public.profiles
      where id = admin_id and role = 'admin'
    )
  );

create policy "permission_grants_owner_delete" on public.permission_grants
  for delete
  to authenticated
  using (public.is_owner());
