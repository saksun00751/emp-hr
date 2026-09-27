-- LINE account links for the Employee App: an employee links their LINE account once (LINE Login),
-- after which they can sign in with LINE and receive notifications through the LINE Official Account.
-- Both tables are service-role only (RLS on, no policies), the same posture as employee_app_sessions:
-- Employees have no auth.users identity, and no Owner/Admin screen needs these rows.

create table public.line_links (
  person_id uuid primary key references public.people(id) on delete cascade,
  -- The LINE Login "userId". It equals the Messaging API user id only when both channels sit under one provider.
  line_user_id text not null check (btrim(line_user_id) <> ''),
  display_name text,
  picture_url text,
  -- Employee-controlled: false stops LINE notifications while keeping the link (LINE Login still works).
  notify_enabled boolean not null default true,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One LINE account belongs to one employee.
create unique index line_links_line_user_id_key on public.line_links (line_user_id);
alter table public.line_links enable row level security;

-- One-time codes that hand a finished LINE Login over to the app (the browser redirects to the app with the
-- code; the app exchanges it for tokens). Only a hash is stored; a code works once and expires quickly.
create table public.line_login_codes (
  code_hash text primary key,
  person_id uuid not null references public.people(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index line_login_codes_expires_at_idx on public.line_login_codes (expires_at);
alter table public.line_login_codes enable row level security;
