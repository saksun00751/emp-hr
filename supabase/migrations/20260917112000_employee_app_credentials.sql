-- Employee App Credential (see CONTEXT.md and ADR-0004): a username
-- (normalized phone number) + bcrypt password hash held on `people` for the
-- External App to authenticate with. This system never verifies it itself
-- — see the `people`/`employments` RLS policies, unchanged by this
-- migration, which still gate only Owner/Admin CRUD access to the record.

alter table public.people
  add column if not exists app_username text,
  add column if not exists app_password_hash text,
  add column if not exists app_must_change_password boolean not null default true;

-- Unique only among non-anonymized records: a later Employee may reuse a
-- phone number that belonged to an anonymized former Employee.
create unique index if not exists people_app_username_key
  on public.people (app_username)
  where app_username is not null and anonymized_at is null;
