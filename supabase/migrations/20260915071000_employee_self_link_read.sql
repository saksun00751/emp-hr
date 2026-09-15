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
