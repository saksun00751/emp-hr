-- Employee App Refresh Token storage (ADR-0009): this system now issues its
-- own Employee App Access Tokens/refresh sessions for the Employee App API
-- (everything except Fueling, which keeps ADR-0006's externally-signed
-- model). A refresh token is never stored in plaintext, only its hash, so a
-- leaked value can't be replayed from a database dump, and a session can be
-- revoked server-side without waiting for its expiry.

create table if not exists public.employee_app_sessions (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id) on delete cascade,
  refresh_token_hash text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists employee_app_sessions_refresh_token_hash_key
  on public.employee_app_sessions (refresh_token_hash);
create index if not exists employee_app_sessions_person_id_idx
  on public.employee_app_sessions (person_id);

alter table public.employee_app_sessions enable row level security;

-- No policies, deliberately: only the service-role client (lib/employee-auth.ts)
-- ever reads or writes this table. Owners/Admins have no legitimate reason to
-- see raw session/refresh-token-hash rows, and Employees have no `auth.users`
-- identity to evaluate an `authenticated`-role policy against in the first
-- place (ADR-0004) — so RLS with zero policies denies everyone but service-role
-- by construction, the same posture as the Fuel API's identity verification
-- having no client-facing table of its own.
