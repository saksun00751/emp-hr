-- One-time bootstrap for a fresh Supabase project, generated from migrations.
-- Run the entire file in the project's SQL Editor. Do not run on an existing schema.
-- Does not copy local users or employee data. Existing review findings are unchanged.
-- For later CLI migration management, reconcile these versions before db push.

begin;

-- Migration: 20260915052131_create_health_check_table.sql
-- Ticket 01: Project foundation.
--
-- This table exists solely to prove that the local Supabase instance is
-- reachable end-to-end (migrations apply, RLS is enforced, and the app's
-- Supabase clients can read/write) before any real domain schema exists.
-- It is intentionally unrelated to the HR domain (see CONTEXT.md) and will
-- be dropped once a real table exists to serve the same smoke-test purpose,
-- or removed outright if no later ticket needs it.
create table if not exists public._health_check (
  id uuid primary key default gen_random_uuid(),
  note text not null,
  created_at timestamptz not null default now()
);

alter table public._health_check enable row level security;

-- Local dev / integration-test only: allow the anon and authenticated roles
-- to read and write so the round-trip test can exercise the same client the
-- app would use, without needing real auth wired up yet (ticket 02+).
create policy "health_check_read" on public._health_check
  for select
  to anon, authenticated
  using (true);

create policy "health_check_insert" on public._health_check
  for insert
  to anon, authenticated
  with check (true);

-- Migration: 20260915053157_create_profiles_table.sql
-- Ticket 02: Owner/Admin login.
--
-- `profiles` is the Owner/Admin account table referenced throughout
-- CONTEXT.md and docs/adr/0001-supabase-auth-with-synthetic-email.md. Each
-- row is 1:1 with an `auth.users` row (Supabase Auth is the identity
-- provider for Owners/Admins only — see ADR-0001; Employees never get an
-- `auth.users` row at all, per CONTEXT.md's decisions log).
--
-- `username` is the Auth Login identifier a person actually types in.
-- Supabase Auth itself only understands `email`, so each account also gets
-- a synthetic, never-emailed address derived deterministically from its
-- username (`<username>@internal.local`) stored as that auth.users row's
-- real `email` column. `contact_email` here is the separate, real address
-- used for human contact (CONTEXT.md: "Contact Email"), never used to sign
-- in.
--
-- `synthetic_email` is stored as a generated column (not a free-standing
-- one an app writer could let drift from `username`) purely so it's easy
-- to read/join against without recomputing the derivation in SQL; the
-- single source of truth for the derivation itself is
-- `lib/auth.ts#usernameToSyntheticEmail`, which every application code path
-- goes through instead of duplicating the `@internal.local` suffix.
--
-- `must_change_password` is included now (per ticket 02's own instructions)
-- so a later migration isn't needed for it, but ticket 02 builds no
-- enforcement of it — that's ticket 03's job.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  synthetic_email text generated always as (lower(username) || '@internal.local') stored,
  role text not null check (role in ('owner', 'admin')),
  contact_email text,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now()
);

-- Defense in depth alongside the `unique` on `username`: since
-- `synthetic_email` is a deterministic function of `username`, this can
-- never actually fire, but it documents the invariant and protects against
-- a future change to the generation expression that breaks it.
create unique index if not exists profiles_synthetic_email_key
  on public.profiles (synthetic_email);

alter table public.profiles enable row level security;

-- Every signed-in Owner/Admin can read their own profile (needed to render
-- "logged in as <username>" and to know their own role). Broader read
-- access (e.g. an Owner listing all Admins) is a later ticket's concern
-- (04: owner manages admins) and gated on `role = owner`, not added here.
create policy "profiles_select_own" on public.profiles
  for select
  to authenticated
  using (id = auth.uid());

-- No insert/update/delete policies for `anon`/`authenticated`: profile rows
-- are only ever written by the service-role client (seed script for now;
-- Owner-driven Admin management in ticket 04), per ADR-0003's
-- Owner-exclusive admin-management decision enforced at the RLS layer, not
-- only in application code.

-- Migration: 20260915055141_owner_manages_admins.sql
-- Ticket 04: Owner manages Admin accounts.
--
-- Two schema additions to `public.profiles`, plus the RLS policies that
-- let an Owner's own authenticated session manage Admin rows directly
-- (rather than only through the service-role client), so RLS is a real
-- second gate and not just documentation.
--
-- `employee_id`: nullable, nullable-by-design per the spec's "Admin ↔
-- Employee link" decision ("not every Admin is required to have one").
-- Stored as a plain `uuid` with NO foreign key constraint yet: the
-- Employee table doesn't exist until ticket 07/11. We deliberately chose
-- "add the column now without an FK, add the FK constraint later" over
-- "wait until the Employee table exists" so this ticket's schema doesn't
-- block on a future ticket, per the ticket's own explicit permission to
-- pick either approach. Ticket 07/11 should add:
--   alter table public.profiles
--     add constraint profiles_employee_id_fkey
--     foreign key (employee_id) references public.employees (id)
--     on delete set null; -- (or "restrict" -- see spec's own open question)
-- and, if desired, a not-yet-possible check that only one profile links to
-- a given employee (unique index on employee_id where not null).
--
-- `is_active`: our chosen mechanism for "Owner can deactivate or delete an
-- Admin account, revoking access" (ticket's own "pick whichever is
-- simpler" note). We picked a boolean flag over hard-deleting the
-- `auth.users`/`profiles` rows because:
--   1. It's reversible (an Owner can undo an accidental deactivation;
--      a hard delete of the auth user is not undoable without recreating
--      the account under a new id, breaking any future `employee_id`
--      links or audit trails).
--   2. It avoids Supabase Auth admin-API edge cases around deleting a
--      user who owns other rows (there are none yet, but ticket 07+ may
--      add Employee-authored-by or similar references).
--   3. Checking it at login (see lib/auth.ts's `signInWithUsername`) is a
--      single, centralized enforcement point, consistent with this
--      codebase's existing pattern for `must_change_password`.
-- Defaults to `true` so every existing row (seeded Owners, and Admins
-- created before this migration in a fresh reset) stays active.
alter table public.profiles
  add column if not exists employee_id uuid,
  add column if not exists is_active boolean not null default true;

-- SECURITY DEFINER helper so RLS policies below can check "is the caller
-- an Owner?" by reading `profiles` without recursively re-invoking RLS on
-- `profiles` itself (which would either infinite-loop or silently see no
-- rows, since the calling role is `authenticated`, not the function
-- owner). Runs as the function's owner (postgres, via migrations), which
-- has row visibility as the table owner regardless of RLS -- this is the
-- standard Supabase/Postgres pattern for "role check used inside that
-- same table's own policies."
create or replace function public.is_owner()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'owner'
  );
$$;

-- Owners can read every profile (needed to list Admins in the new /admin
-- UI). Additive alongside ticket 02's "profiles_select_own" -- Postgres
-- ORs multiple permissive policies together, so a non-Owner still only
-- ever sees their own row via that existing policy, while an Owner's
-- session additionally satisfies this one.
create policy "profiles_owner_select_all" on public.profiles
  for select
  to authenticated
  using (public.is_owner());

-- Owner-exclusive writes to Admin rows, enforced at the RLS layer per
-- ADR-0003 and this ticket's own acceptance criterion ("RLS blocks the
-- underlying query too, not just an application-level check"). Restricted
-- to `role = 'admin'` rows (both the existing row via USING, and the
-- attempted new/changed row via WITH CHECK) so an Owner session can never
-- use these policies to edit another Owner's row or promote a row to
-- `owner` -- Admin account management is scoped to Admin accounts only.
--
-- `lib/admins.ts`'s service-layer functions route their actual table
-- reads/writes through the *caller's own* authenticated client (not the
-- service-role client) specifically so these policies are the real gate,
-- not bypassed defense-in-depth theater. The one piece that cannot go
-- through RLS at all -- creating/resetting the underlying `auth.users`
-- row's password -- necessarily uses the Supabase Auth admin API (service
-- role), since that's an Auth-service operation, not a table query.
create policy "profiles_owner_insert_admin" on public.profiles
  for insert
  to authenticated
  with check (public.is_owner() and role = 'admin');

create policy "profiles_owner_update_admin" on public.profiles
  for update
  to authenticated
  using (public.is_owner() and role = 'admin')
  with check (public.is_owner() and role = 'admin');

create policy "profiles_owner_delete_admin" on public.profiles
  for delete
  to authenticated
  using (public.is_owner() and role = 'admin');

-- Migration: 20260915060200_permission_matrix.sql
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

-- Migration: 20260915061500_permission_grants_admin_self_select.sql
-- Prefactor ahead of tickets 07/08/10: those tickets' resource CRUD needs
-- to check whether the *currently signed-in Admin* has a given permission,
-- but ticket 05's RLS on `permission_grants` only lets Owners read the
-- table. Without this, each of 07/08/10 would independently need to decide
-- how an Admin's own grant gets read at enforcement time (service-role
-- client vs. a new policy) -- resolving it once here keeps the three
-- parallel tickets consistent and avoids three different answers to the
-- same question.
--
-- This adds exactly one policy: an authenticated Admin (or Owner, though
-- Owners never have rows here per ticket 05) may select their own rows.
-- It does not add insert/update/delete for self -- an Admin can see their
-- own grants but never change them, consistent with "Owner assigns
-- permissions" (CONTEXT.md's Permission Matrix definition).
create policy "permission_grants_self_select" on public.permission_grants
  for select
  to authenticated
  using (admin_id = auth.uid());

-- Migration: 20260915063000_employee_crud.sql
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

-- Migration: 20260915064000_website_content.sql
-- Ticket 08: Website Content editing (admin side).
--
-- Settles the previously-deferred "initial Website Content page list"
-- (spec's Out of Scope / CONTEXT.md's open question): Home, About Us,
-- Contact, Careers -- the exact four candidates floated during grilling,
-- with no strong reason found to add or drop any of them. See this
-- ticket's `## Comments` section in
-- .scratch/hr-back-office/issues/08-website-content-editing.md for the
-- full rationale.
--
-- `pages` is a FIXED set of rows -- per the spec's "Website Content model"
-- decision ("No dynamic page creation/deletion by Admins") and this
-- ticket's own acceptance criterion ("No UI exists for creating or
-- deleting pages"), the four rows below are seeded directly in this
-- migration, not created through any service-layer function or UI. There
-- is deliberately no insert/update/delete RLS policy for `pages` at all
-- (see below) -- not even for Owners -- since nothing in this build ever
-- writes to this table again after this migration.
create table if not exists public.pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  sort_order int not null,
  created_at timestamptz not null default now()
);

insert into public.pages (slug, title, sort_order) values
  ('home', 'Home', 1),
  ('about-us', 'About Us', 2),
  ('contact', 'Contact', 3),
  ('careers', 'Careers', 4)
on conflict (slug) do nothing;

-- `content_blocks` holds the actual editable text/image content within a
-- page. Kept deliberately simple per the ticket's "keep the shape simple"
-- instruction: `block_type` is `text` or `image`; `content` holds either
-- the literal text (for `text`) or an image URL/path (for `image`) --
-- both are just a string as far as this schema cares, the distinction is
-- purely for the UI to know which control to render. `position` is a
-- plain integer for display order within a page (lower first), not a
-- fractional/linked-list ordering scheme, since blocks are seeded once and
-- never reordered or added to by this ticket's UI.
--
-- Like `pages`, block *rows* are fixed (seeded below, one per page) --
-- this ticket's acceptance criteria only ever talk about *editing* a
-- block's existing content ("view a page's current content blocks" /
-- "edit a page's content blocks and save changes"), never adding or
-- removing one. So there is no insert/delete policy or service-layer
-- function for content_blocks either -- only select and update.
create table if not exists public.content_blocks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages (id) on delete cascade,
  block_type text not null check (block_type in ('text', 'image')),
  position int not null,
  content text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists content_blocks_page_id_idx
  on public.content_blocks (page_id, position);

insert into public.content_blocks (page_id, block_type, position, content)
select p.id, 'text', 1, 'Welcome to ' || p.title || '. Edit this text from the admin panel.'
from public.pages p
where not exists (
  select 1 from public.content_blocks cb where cb.page_id = p.id
);

alter table public.pages enable row level security;
alter table public.content_blocks enable row level security;

-- `pages` is Website Content resource metadata (CONTEXT.md: "Website
-- Content: ... a fixed, pre-defined set of public pages"), so per the
-- spec's "Permission enforcement point" decision ("every service-layer
-- function that ... reads ... Website Content checks the permission
-- matrix first, and RLS policies ... enforce the same rule as a second
-- layer"), listing pages is gated the same way as reading their content --
-- an Owner (always) or an Admin granted `website_content:read`. This is
-- the "your call" the ticket flagged; going with the uniform rule rather
-- than carving out an exception for page metadata keeps exactly one
-- enforcement story for the whole resource instead of two.
create policy "pages_read" on public.pages
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'read'
        and granted = true
    )
  );

-- Same read gate for the actual block content.
create policy "content_blocks_read" on public.content_blocks
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'read'
        and granted = true
    )
  );

-- Editing a block's content requires `website_content:update` (or Owner).
-- `with check` repeats the same condition so a session that satisfies
-- `using` at read time can't be raced/changed into satisfying only a
-- weaker check on write.
create policy "content_blocks_update" on public.content_blocks
  for update
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'update'
        and granted = true
    )
  )
  with check (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'website_content'
        and action = 'update'
        and granted = true
    )
  );

-- Migration: 20260915065000_company_settings.sql
-- Ticket 10: Company Settings (branding + theme config).
--
-- `company_settings` is a singleton, per the spec's "Company Settings
-- model" Implementation Decision ("a single-row ... settings record ...
-- consistent with the single-tenant ADR-0002") and CONTEXT.md's
-- distinction from Website Content: this is site-wide, non-page
-- configuration (branding, theme, company info), not per-page blocks.
--
-- Singleton enforcement: `id` is a `smallint` constrained with
-- `check (id = 1)`, which -- combined with `id` being the primary key --
-- makes a second row a straightforward constraint violation rather than
-- something the application has to remember to prevent. This is the
-- simplest of the ticket's offered options that still gives a real
-- database-level guarantee (over "just never insert a second row and
-- don't worry about it"), and it costs nothing extra since the row is
-- seeded once, right here, by this migration -- the service layer
-- (`lib/company-settings.ts`) never inserts; it only ever selects/updates
-- the single `id = 1` row.
create table if not exists public.company_settings (
  id smallint primary key default 1 check (id = 1),
  company_name text not null default 'Company',
  logo_url text,
  -- Theme configuration kept deliberately small per the ticket's own
  -- "doesn't need to be elaborate" note -- two colors plus an optional
  -- accent, as plain columns rather than a jsonb blob, so the RLS/service
  -- layer and the minimal UI below don't need to agree on a schema-less
  -- shape for something this small. A future ticket that needs a richer
  -- theme can widen this without touching the singleton/RLS structure.
  theme_primary_color text not null default '#111827',
  theme_secondary_color text not null default '#f3f4f6',
  updated_at timestamptz not null default now()
);

insert into public.company_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.company_settings enable row level security;

-- RLS follows the exact pattern tickets 04/05 established: a real gate on
-- the caller's own authenticated client (lib/company-settings.ts routes
-- its queries through that client, never the service-role client), keyed
-- off `permission_grants` for the `company_settings` resource, with
-- `is_owner()` (ticket 04's security-definer helper) as the Owner
-- short-circuit -- CONTEXT.md's "Owners are not subject to the permission
-- matrix."
--
-- `read` and `update` are both treated as meaningful here (the ticket's
-- own "your call" on this): an Admin granted only `company_settings:read`
-- can view current branding/theme but has no path to change it, matching
-- user story 28's phrasing ("edit ... so that ... identity stays current"
-- implies edit is a distinct, separately-grantable capability from view).
-- This mirrors how Employees' spec explicitly calls out read-only access
-- (user story 22) as a real, intentional case rather than all-or-nothing.
--
-- No insert/delete policies: the singleton row is seeded once by this
-- migration and never inserted or deleted by the application, so there is
-- nothing for an insert/delete policy to usefully gate -- omitting them
-- means insert/delete simply fall through to Postgres's RLS default deny,
-- which is exactly the behavior we want (nobody, including an Owner via
-- the app, should be creating a second row or deleting the only one).
create policy "company_settings_select" on public.company_settings
  for select
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'company_settings'
        and action = 'read'
        and granted = true
    )
  );

create policy "company_settings_update" on public.company_settings
  for update
  to authenticated
  using (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'company_settings'
        and action = 'update'
        and granted = true
    )
  )
  with check (
    public.is_owner()
    or exists (
      select 1 from public.permission_grants
      where admin_id = auth.uid()
        and resource = 'company_settings'
        and action = 'update'
        and granted = true
    )
  );

-- Migration: 20260915070000_add_theme_preference_to_profiles.sql
-- Ticket 06: dark/light theme toggle in the admin panel.
--
-- Personal preference, per CONTEXT.md's Theming decision ("dark mode
-- applies to the admin panel only") and spec user story 31 ("I want my
-- theme preference to persist across sessions"). Stored as a new nullable
-- column on `profiles` rather than client-side storage (cookie/
-- localStorage) because the ticket's acceptance criterion is "persists
-- across a logout/login cycle for the *same account*" -- read literally,
-- that's an account-scoped guarantee, not a device-scoped one. A cookie
-- or localStorage value would satisfy "persists across sessions on this
-- browser" but would not follow the same account to a different device or
-- browser, and worse, would leak Account A's chosen theme to whichever
-- Account B next signs in on the same browser (device storage isn't
-- scoped per-account the way a `profiles` row is). Storing it on the
-- `profiles` row sidesteps both problems for free, at the cost of one
-- extra column on an already-existing single-row-by-`auth.uid()` lookup.
--
-- `null` means "no preference set yet" -- distinct from an explicit
-- `'light'` -- so a freshly created or never-toggled account defers to the
-- browser's OS-level `prefers-color-scheme` (handled client-side, see
-- app/layout.tsx's inline script) instead of being silently forced into
-- one theme the first time they open the admin panel.
alter table public.profiles
  add column if not exists theme_preference text
    check (theme_preference in ('light', 'dark'));

comment on column public.profiles.theme_preference is
  'Personal dark/light mode preference for the admin panel UI (ticket 06). NULL = no preference set yet, defer to OS-level prefers-color-scheme.';

-- No RLS policy change for reads: `profiles_select_own` (ticket 02
-- migration) already lets a signed-in Owner/Admin read every column of
-- their own row, this one included.
--
-- Deliberately no new self-service RLS update policy either. `profiles`
-- has no insert/update/delete policy for `authenticated` at all (ADR-0003:
-- writes are service-role only) -- this migration doesn't poke a new hole
-- in that for one column. Instead `lib/theme.ts#setThemePreference` routes
-- its write through the service-role client, scoped to exactly the
-- caller's own already-authenticated `auth.uid()` (never client-supplied),
-- the same pattern `lib/auth.ts#changePassword` already uses to clear
-- `must_change_password` on the caller's own row.

-- Migration: 20260915071000_employee_self_link_read.sql
-- Ticket 11: Owner/Admin optional link to an Employee record.
--
-- User story 9-10 (spec): "I want to see our own HR data connected to our
-- system login." An Owner/Admin whose `profiles.employee_id` is set should
-- be able to see that one Employee's name/position from their own profile
-- view — regardless of whether they've separately been granted
-- `employees:read` in the permission matrix. Seeing your own name/position
-- reflected back (it's literally who you are, already visible to you via
-- your own authenticated session) is a different, narrower thing than
-- browsing/reading the full Employees list, which is what `employees:read`
-- gates (ticket 07).
--
-- Additive policy: Postgres RLS policies for the same command are OR'd
-- together (permissive by default), so this does not weaken
-- `employees_select` (ticket 07, requires the `employees:read` grant) — it
-- just adds one more legitimate way to see a row: your own linked one.
create policy "employees_select_own_linked" on public.employees
  for select
  to authenticated
  using (
    id = (select employee_id from public.profiles where id = auth.uid())
  );

-- Migration: 20260915080000_public_website_content_access.sql
-- Ticket 09: Public website rendering.
--
-- An unauthenticated site visitor is not an Owner or an Admin at all --
-- there is no `profiles` row and no `permission_grants` row for them, so
-- the existing `pages_read` / `content_blocks_read` policies (migration
-- 20260915064000_website_content.sql), which only grant `select` to the
-- `authenticated` role gated by `website_content:read`, correctly deny a
-- real anonymous HTTP request. That's the right gate for the *admin* read
-- path but wrong for public rendering -- see lib/website-content.ts's
-- `getPublicPageBySlug` docstring for the matching application-layer
-- change.
--
-- `pages` and `content_blocks` only ever hold the fixed, pre-seeded rows
-- from ticket 08's migration (Home/About Us/Contact/Careers, one text
-- block each) -- there is no service-layer function or UI anywhere in
-- this build that inserts additional rows into either table. So granting
-- unconditional `select` to the `anon` role here does not expose
-- anything beyond the four fixed public pages and their blocks; there is
-- structurally nothing else in either table for it to expose. If a
-- future ticket ever adds real dynamic page/block creation, this policy
-- would need to be revisited alongside it.
create policy "pages_public_read" on public.pages
  for select
  to anon
  using (true);

create policy "content_blocks_public_read" on public.content_blocks
  for select
  to anon
  using (true);

-- Migration: 20260917114000_add_profile_display_name.sql
alter table public.profiles
  add column display_name text;

update public.profiles
set display_name = username
where display_name is null;

alter table public.profiles
  alter column display_name set default 'ผู้ใช้งาน',
  alter column display_name set not null,
  add constraint profiles_display_name_length
    check (char_length(btrim(display_name)) between 1 and 100);

comment on column public.profiles.display_name is
  'Editable human-readable name for Owner/Admin UI; never used for authentication.';

-- Migration: 20260917114224_remove_profile_employee_link.sql
drop policy if exists "people_select_own_linked" on public.people;
drop policy if exists "employments_select_own_linked" on public.employments;

alter table public.profiles
  drop constraint if exists profiles_employee_id_fkey,
  drop column if exists employee_id;

-- Migration: 20260917120744_add_permission_presets.sql
create table public.permission_presets (
  id bigint generated by default as identity primary key,
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint permission_presets_name_length check (char_length(btrim(name)) between 1 and 80),
  constraint permission_presets_description_length check (description is null or char_length(description) <= 240)
);
create unique index permission_presets_name_unique on public.permission_presets (lower(btrim(name)));
create table public.permission_preset_grants (
  preset_id bigint not null references public.permission_presets(id) on delete cascade,
  resource text not null check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles')),
  action text not null check (action in ('create', 'read', 'update', 'delete')),
  granted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (preset_id, resource, action)
);
alter table public.profiles add column permission_preset_id bigint references public.permission_presets(id) on delete set null;
create index profiles_permission_preset_id_idx on public.profiles(permission_preset_id);
alter table public.permission_presets enable row level security;
alter table public.permission_preset_grants enable row level security;
create policy "permission_presets_owner_select" on public.permission_presets for select to authenticated using ((select public.is_owner()));
create policy "permission_presets_owner_insert" on public.permission_presets for insert to authenticated with check ((select public.is_owner()));
create policy "permission_presets_owner_update" on public.permission_presets for update to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
create policy "permission_preset_grants_owner_select" on public.permission_preset_grants for select to authenticated using ((select public.is_owner()));
create policy "permission_preset_grants_owner_insert" on public.permission_preset_grants for insert to authenticated with check ((select public.is_owner()));
create policy "permission_preset_grants_owner_update" on public.permission_preset_grants for update to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
insert into public.permission_presets (id, name, description) values
  (1, 'บัญชี', 'ดูข้อมูลที่จำเป็นสำหรับงานบัญชีและเอกสารองค์กร'),
  (2, 'ผู้ดูแลระบบ', 'จัดการข้อมูลทุกโมดูลในระบบหลังบ้าน'),
  (3, 'พนักงานธุรการ', 'จัดการข้อมูลพนักงานและงานสนับสนุนทั่วไป');
select setval(pg_get_serial_sequence('public.permission_presets', 'id'), 3, true);
insert into public.permission_preset_grants (preset_id, resource, action, granted)
select 2, resource, action, true from unnest(array['employees', 'company_settings', 'departments', 'vehicles']) resource cross join unnest(array['create', 'read', 'update', 'delete']) action;
insert into public.permission_preset_grants (preset_id, resource, action, granted) values
  (1, 'employees', 'read', true), (1, 'departments', 'read', true), (1, 'vehicles', 'read', true),
  (3, 'employees', 'create', true), (3, 'employees', 'read', true), (3, 'employees', 'update', true),
  (3, 'departments', 'read', true), (3, 'vehicles', 'read', true), (3, 'vehicles', 'update', true);

-- Migration: 20260917121245_add_worksites_to_permission_presets.sql
alter table public.permission_preset_grants
  drop constraint permission_preset_grants_resource_check,
  add constraint permission_preset_grants_resource_check
    check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites'));
insert into public.permission_preset_grants (preset_id, resource, action, granted)
select 2, 'worksites', action, true from unnest(array['create', 'read', 'update', 'delete']) action;

notify pgrst, 'reload schema';
commit;
