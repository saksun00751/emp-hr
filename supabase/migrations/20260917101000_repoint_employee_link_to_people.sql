-- `profiles.employee_id` (the Owner/Admin <-> Employee link) pointed at
-- `employees(id)`; it now points at `people(id)` instead, since People is
-- the canonical "who this account is" identity going forward. No data
-- carried forward -- every account's `employee_id` is null today.
alter table public.profiles
  drop constraint if exists profiles_employee_id_fkey;
alter table public.profiles
  add constraint profiles_employee_id_fkey
  foreign key (employee_id) references public.people (id)
  on delete set null;

-- Ticket 11's "see your own linked HR data" policy, carried over from
-- `employees_select_own_linked` (migration 20260915071000) onto `people`
-- now that People is what `profiles.employee_id` links to. Additive: RLS
-- policies for the same command are OR'd together, so this doesn't weaken
-- `people_select` (still requires the `employees:read` grant) — it just
-- adds one more legitimate way to see a row: your own linked one.
create policy "people_select_own_linked" on public.people
  for select
  to authenticated
  using (
    id = (select employee_id from public.profiles where id = auth.uid())
  );

-- Same carve-out on `employments`, so "your own position" (not just your
-- own name) can render on `/admin` without an `employees:read` grant --
-- `employments_access`'s existing `for all` policy always requires that
-- grant, with no self-link exception of its own.
create policy "employments_select_own_linked" on public.employments
  for select
  to authenticated
  using (
    person_id = (select employee_id from public.profiles where id = auth.uid())
  );
