# 02: Owner/Admin login with username + password

**What to build:** the Auth Login flow described in CONTEXT.md — an Owner or Admin signs in with a username and password, not an email. The system resolves the username to its synthetic Supabase Auth email server-side, then authenticates normally through Supabase Auth. A minimal authenticated admin panel shell exists to land on after login.

**Blocked by:** 01 (project foundation)

**Status:** ready-for-agent

- [x] Profile schema exists distinguishing `owner` and `admin` roles, with `username`, a synthetic Supabase Auth email, and a separate `contact_email` field
- [x] A seeded Owner account can log in with username + password
- [x] Submitting a username that doesn't exist, or a correct username with the wrong password, is rejected with a generic error (no username enumeration)
- [x] After successful login, the user lands on an authenticated admin panel shell (no feature content required yet, just proof of an authenticated session)
- [x] Logout ends the session and returns to the login screen
- [x] Integration test: seeded Owner logs in via the service-layer auth function and receives a valid session; wrong password is rejected

## Comments

Implemented. New migration `supabase/migrations/20260915053157_create_profiles_table.sql` adds `public.profiles` (id references `auth.users`, `username` unique, `synthetic_email` as a generated column `lower(username) || '@internal.local'`, `role` check `owner`/`admin`, `contact_email`, `must_change_password` per the ticket's own note — no enforcement built, that's ticket 03). RLS: only a `select` policy for a user to read their own row; all writes go through the service-role client (seed script now, Owner-driven Admin management in ticket 04), enforcing ADR-0003's "Owner-exclusive, at the RLS layer too" at the schema level from day one.

`lib/auth.ts` is the service layer: `usernameToSyntheticEmail` (single source of truth for the `@internal.local` derivation), `signInWithUsername(username, password, supabase?)` (calls `supabase.auth.signInWithPassword` with the derived email; throws the same `GENERIC_LOGIN_ERROR` for unknown username, wrong password, or any other failure), `getCurrentProfile(supabase)` (reads the caller's own profile back via RLS), and `signOut(supabase)`. No separate DB lookup by username before authenticating — the email is purely derived, so there's no query result whose presence/absence could leak whether a username exists; Supabase Auth's own `signInWithPassword` already returns an identical error for both "no such user" and "wrong password" at the API level, and we always re-wrap it as the same message regardless.

Added `@supabase/ssr` and `lib/supabase/action.ts` (`createServerActionSupabaseClient`) for cookie-backed sessions in Server Components/Actions/Route Handlers — this is the "cookie-based session forwarding" ticket 01 flagged as deferred to this ticket. The existing cookie-less `lib/supabase/server.ts` client is unchanged and remains what `lib/auth.ts`'s default parameter and the integration tests use (no Next.js request context in Vitest).

UI: `app/login/page.tsx` (redirects to `/admin` if already signed in) + `app/login/login-form.tsx` (client component, `useActionState`) + `app/login/actions.ts` (`loginAction` Server Action — signs in via the cookie-backed client, redirects to `/admin`). `app/admin/page.tsx` is the minimal shell: redirects to `/login` if `getCurrentProfile` returns null, otherwise renders "Logged in as `<username>` (`<role>`)" plus a logout button wired to `app/admin/actions.ts`'s `logoutAction` (`supabase.auth.signOut()` then redirect to `/login`).

Seed data: `scripts/seed-owner.mjs` (`npm run seed:owner -- --username=... --password=... [--contact-email=...]`), documented in README.md under a new "Auth / seeding the first Owner account" section. It's a plain `.mjs` script (not TypeScript) using the service-role client directly, so it has no compiled-code dependency on `lib/`; it duplicates the one-line synthetic-email derivation with a comment pointing back at `lib/auth.ts` as the source of truth.

Tests: `tests/integration/auth.test.ts`, three cases, all calling `signInWithUsername`/`getCurrentProfile` directly against the real local Supabase instance (no mocking) — seeded Owner logs in and can read back their own profile through the resulting session; wrong password is rejected with the generic message; unknown username is rejected with the identical generic message. `npm run supabase:start` + `npm run supabase:db reset` (to apply the new migration) + `npm test` all verified locally: 4/4 passing (1 from ticket 01, 3 new). Also manually smoke-tested the full browser flow (wrong password shows the generic error, correct login lands on `/admin` showing "Logged in as owner (owner)", logout returns to `/login`, and `/admin` then redirects unauthenticated visitors back to `/login`) and confirmed `npm run build` succeeds with `/login` and `/admin` compiling as dynamic routes.

Deviations from the ticket: none in scope. Two implementation choices worth flagging: (1) the synthetic email is *derived*, not looked up in a table, before calling Supabase Auth — this is a stronger anti-enumeration property than "look up then compare," since there's no pre-auth query at all whose result could differ between valid/invalid usernames; (2) `profiles.synthetic_email` is a generated column rather than a plain stored one, so it can never drift from `username` by construction, even though the login path itself never reads it (it re-derives independently via `usernameToSyntheticEmail`).
