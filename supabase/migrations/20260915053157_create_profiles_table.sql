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
