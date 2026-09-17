-- Enforce account state at the database boundary, not only at login.
-- A session can outlive an account deactivation, and a Server Action can be
-- called without going through the admin layout. These restrictive policies
-- therefore AND an active, password-ready account check with every HR-data
-- policy that already exists.

create or replace function public.is_active_and_password_ready()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_active = true
      and must_change_password = false
  );
$$;

-- Keep the existing owner-only profile policies, but ensure a deactivated or
-- forced-change Owner cannot use them through a direct authenticated query.
create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'owner'
      and is_active = true
      and must_change_password = false
  );
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'employees',
    'permission_grants',
    'pages',
    'content_blocks',
    'company_settings'
  ] loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready())',
      table_name || '_active_account_guard', table_name
    );
  end loop;
end $$;

comment on function public.is_active_and_password_ready() is
  'True only for an authenticated active account that has completed any forced password change.';
