-- Owner/Admin Auth Login identities and Employee records are separate
-- domains. Remove the former optional profile -> person relationship and
-- the read-policy exceptions that existed only to support that link.
drop policy if exists "people_select_own_linked" on public.people;
drop policy if exists "employments_select_own_linked" on public.employments;

alter table public.profiles
  drop constraint if exists profiles_employee_id_fkey,
  drop column if exists employee_id;

notify pgrst, 'reload schema';
