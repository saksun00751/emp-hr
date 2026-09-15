# 01: Project foundation: Supabase + test runner setup

**What to build:** the plumbing that every later ticket depends on — a working local Supabase instance, a configured Supabase client in the Next.js app, and a test runner wired to run integration tests against that local instance (no mocking of the Supabase client). Nothing user-facing yet.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [x] `supabase start` (via the Supabase CLI) brings up a local Postgres + Auth instance for this project
- [x] A Supabase client is configured in the app for both server and client usage, reading connection details from environment variables
- [x] A test runner (Vitest, per the spec's testing decisions) is installed and configured to run against the local Supabase instance
- [x] One trivial integration test exists and passes, proving a test can read/write to the local Supabase Postgres instance end to end
- [x] Migrations are tracked under Supabase's migration tooling so schema changes in later tickets are reproducible

## Comments

Implemented. `supabase init` scaffolded `supabase/` (config.toml + migrations dir); one migration (`supabase/migrations/20260915052131_create_health_check_table.sql`) creates a trivial `_health_check` table (RLS-enabled, anon/authenticated read+insert policies) used only to prove the round-trip. `lib/supabase/{client,server,admin}.ts` provide browser, server (anon-key), and service-role clients, all env-var driven (`lib/supabase/env.ts` validates presence with clear errors). Vitest is configured (`vitest.config.ts`, `tests/setup-env.ts` loads `.env.local` since Next's own loader skips it under `NODE_ENV=test`); `tests/integration/supabase-roundtrip.test.ts` inserts and reads back a row via `createServerSupabaseClient()` against a real `supabase start` instance — no mocking. `.env.local.example` documents the three required env vars; README.md documents `supabase start`/`supabase stop` as prerequisites and how to run tests. Verified: `npm test` passes 1/1 against a locally started Supabase instance (Colima + Docker CLI installed for this environment since Docker Desktop wasn't present). One deviation: dropped the `server-only` package guard on the server/admin clients — it throws unconditionally outside a bundler that sets the `react-server` resolve condition (plain Node/Vitest included), which would break every future test that imports the service layer per the spec's "no mocking" testing decision; see comments in `lib/supabase/server.ts` and `lib/supabase/admin.ts`.
