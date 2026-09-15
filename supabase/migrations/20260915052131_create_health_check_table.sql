-- Ticket 01: Project foundation.
--
-- This table exists solely to prove that the local Supabase instance is
-- reachable end-to-end (migrations apply, RLS is enforced, and the app's
-- Supabase clients can read/write) before any real domain schema exists.
-- It is intentionally unrelated to the HR domain (see CONTEXT.md) and will
-- be dropped once a real table exists to serve the same smoke-test purpose,
-- or removed outright if no later ticket needs it.
create table if not exists public._health_check (
  id uuid primary key default gen_random_uuid(),
  note text not null,
  created_at timestamptz not null default now()
);

alter table public._health_check enable row level security;

-- Local dev / integration-test only: allow the anon and authenticated roles
-- to read and write so the round-trip test can exercise the same client the
-- app would use, without needing real auth wired up yet (ticket 02+).
create policy "health_check_read" on public._health_check
  for select
  to anon, authenticated
  using (true);

create policy "health_check_insert" on public._health_check
  for insert
  to anon, authenticated
  with check (true);
