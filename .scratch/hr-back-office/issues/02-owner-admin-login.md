# 02: Owner/Admin login with username + password

**What to build:** the Auth Login flow described in CONTEXT.md — an Owner or Admin signs in with a username and password, not an email. The system resolves the username to its synthetic Supabase Auth email server-side, then authenticates normally through Supabase Auth. A minimal authenticated admin panel shell exists to land on after login.

**Blocked by:** 01 (project foundation)

**Status:** ready-for-agent

- [ ] Profile schema exists distinguishing `owner` and `admin` roles, with `username`, a synthetic Supabase Auth email, and a separate `contact_email` field
- [ ] A seeded Owner account can log in with username + password
- [ ] Submitting a username that doesn't exist, or a correct username with the wrong password, is rejected with a generic error (no username enumeration)
- [ ] After successful login, the user lands on an authenticated admin panel shell (no feature content required yet, just proof of an authenticated session)
- [ ] Logout ends the session and returns to the login screen
- [ ] Integration test: seeded Owner logs in via the service-layer auth function and receives a valid session; wrong password is rejected
