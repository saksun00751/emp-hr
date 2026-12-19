-- An Owner may create another Owner from the admin panel. Only insert is
-- allowed: Owner rows still cannot be updated or deleted through this path.
create policy "profiles_owner_insert_owner" on public.profiles
  for insert
  to authenticated
  with check (public.is_owner() and role = 'owner');
