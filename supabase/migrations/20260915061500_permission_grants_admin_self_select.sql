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
