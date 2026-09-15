# 03: Forced password change on first login

**What to build:** an account flagged as needing a password change (`must_change_password`) is required to set a new password immediately after authenticating, before it can reach any other screen in the admin panel.

**Blocked by:** 02 (Owner/Admin login)

**Status:** ready-for-agent

- [x] Profile schema has a `must_change_password` boolean
- [x] Logging in with an account where `must_change_password = true` redirects to a "set a new password" screen instead of the admin panel
- [x] Submitting a new password on that screen updates the Supabase Auth password, clears `must_change_password`, and proceeds to the admin panel
- [x] Attempting to navigate directly to any other admin panel route while `must_change_password = true` redirects back to the password-change screen
- [x] Integration test: an account with `must_change_password = true` is blocked from a protected action until the password is changed, then proceeds normally

## Comments

`must_change_password` already existed on `public.profiles` from ticket 02's migration (unused until now) — no new migration needed.

`lib/auth.ts` gained two functions: `requiresPasswordChange(profile)` (a single, centralized `profile?.must_change_password ?? false` check — the login redirect, the `/admin` layout gate, and the tests all call this instead of each re-checking the field, so there's exactly one definition of "blocked") and `changePassword(supabase, newPassword)` (reads the caller's own `auth.uid()` off the given client's session, calls `supabase.auth.updateUser({ password })` on that same client, then clears `must_change_password` via the service-role client scoped to that same `user.id`). The service-role write is necessary because `profiles` (per ticket 02's RLS) has no self-service update policy at all — only `profiles_select_own` — consistent with ADR-0003's "writes are service-role only" stance; this ticket doesn't loosen that, it just adds one more service-role write path alongside the seed script.

New route: `app/change-password/` (page.tsx, actions.ts, change-password-form.tsx), a top-level route (sibling of `/login` and `/admin`, not nested under `/admin`) so it isn't itself subject to the `/admin` layout's redirect-to-here check, which would otherwise loop. `ChangePasswordPage` redirects to `/login` if unauthenticated and to `/admin` if `must_change_password` is already `false` (so visiting it directly once done is a no-op redirect, not an error). `changePasswordAction` re-validates both of those server-side (never trusts the client only got here because it was supposed to), requires the new password to be at least 8 characters and match its confirmation, then calls `changePassword` and redirects to `/admin`.

Enforcement for "any other admin route" is a new `app/admin/layout.tsx` — it wraps every route under `/admin` (present and future), calls `getCurrentProfile`, and redirects to `/login` (no session) or `/change-password` (`must_change_password = true`) before any child page renders. `app/admin/page.tsx` itself is unchanged (it still does its own `getCurrentProfile` call for display purposes, i.e. "logged in as `<username>`"); the layout is the actual enforcement point, so a future `/admin/employees` or similar route gets the gate for free without remembering to add the check itself.

Login flow: `app/login/actions.ts`'s `loginAction` now fetches the profile right after `signInWithUsername` succeeds and redirects to `/change-password` instead of `/admin` when `requiresPasswordChange` is true. `app/login/page.tsx`'s "already signed in" redirect does the same check, so a `must_change_password` account visiting `/login` while already authenticated lands on `/change-password` directly instead of bouncing through `/admin` first.

Tests: `tests/integration/change-password.test.ts`, three cases, calling `lib/auth.ts` directly against the real local Supabase instance (no mocking, no Next.js rendering — matches ticket 02's testing style). Since there's no Admin-creation UI yet (ticket 04 is what will set the flag in practice), tests seed it directly via the service-role client, per this ticket's own scope note. Case 1 is the acceptance criterion end-to-end: seed an admin with `must_change_password = true`, sign in, assert `requiresPasswordChange(profile)` is `true` (this is the same check the `/admin` layout uses — "blocked from a protected action" is represented by this shared gate, since no other resource's CRUD exists yet to block), call `changePassword`, assert the flag is now `false`, sign out, assert the old temporary password is now rejected, and assert the new password signs in successfully. Case 2 confirms an account without the flag never reports `requiresPasswordChange`. Case 3 confirms `changePassword` throws when called with no signed-in user (defense against a client that somehow reaches the action without a session).

Verified locally: `npm run supabase:start` + `npx supabase db reset` + `npm test` → 7/7 passing (4 from ticket 01/02, 3 new). `npm run build` succeeds (`/change-password` compiles as a dynamic route alongside `/login` and `/admin`). Also manually smoke-tested the full browser flow: seeded an Admin with `must_change_password = true`, logged in → landed on `/change-password` (not `/admin`); navigated directly to `/admin` while still flagged → bounced back to `/change-password`; submitted a new password → landed on `/admin` showing "Logged in as newadmin (admin)"; revisited `/change-password` directly afterward → bounced to `/admin` (no-op, flag already clear); logged out → back at `/login`.

Deviations from the ticket: none in scope. One implementation choice worth flagging: `/change-password` is a top-level route rather than nested under `/admin`, specifically so the `/admin` layout's own gate doesn't have to special-case its own destination — this keeps the layout's redirect logic a plain two-branch check instead of needing an exemption for one specific child route.
