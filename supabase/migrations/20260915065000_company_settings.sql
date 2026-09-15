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
