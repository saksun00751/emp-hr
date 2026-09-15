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
