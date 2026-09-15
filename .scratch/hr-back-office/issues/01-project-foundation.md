# 01: Project foundation: Supabase + test runner setup

**What to build:** the plumbing that every later ticket depends on — a working local Supabase instance, a configured Supabase client in the Next.js app, and a test runner wired to run integration tests against that local instance (no mocking of the Supabase client). Nothing user-facing yet.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `supabase start` (via the Supabase CLI) brings up a local Postgres + Auth instance for this project
- [ ] A Supabase client is configured in the app for both server and client usage, reading connection details from environment variables
- [ ] A test runner (Vitest, per the spec's testing decisions) is installed and configured to run against the local Supabase instance
- [ ] One trivial integration test exists and passes, proving a test can read/write to the local Supabase Postgres instance end to end
- [ ] Migrations are tracked under Supabase's migration tooling so schema changes in later tickets are reproducible
