# 03: Forced password change on first login

**What to build:** an account flagged as needing a password change (`must_change_password`) is required to set a new password immediately after authenticating, before it can reach any other screen in the admin panel.

**Blocked by:** 02 (Owner/Admin login)

**Status:** ready-for-agent

- [ ] Profile schema has a `must_change_password` boolean
- [ ] Logging in with an account where `must_change_password = true` redirects to a "set a new password" screen instead of the admin panel
- [ ] Submitting a new password on that screen updates the Supabase Auth password, clears `must_change_password`, and proceeds to the admin panel
- [ ] Attempting to navigate directly to any other admin panel route while `must_change_password = true` redirects back to the password-change screen
- [ ] Integration test: an account with `must_change_password = true` is blocked from a protected action until the password is changed, then proceeds normally
