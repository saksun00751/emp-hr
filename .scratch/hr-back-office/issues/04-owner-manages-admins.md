# 04: Owner manages Admin accounts

**What to build:** the full Owner-exclusive lifecycle for Admin accounts — create (with a temporary password), edit username, force-reset password, deactivate/delete, and optionally link to an Employee record. Per ADR-0003, this is never delegable through the permission matrix; it's gated on `role = owner` in both application code and RLS.

**Blocked by:** 02 (Owner/Admin login), 03 (forced password change)

**Status:** ready-for-agent

- [ ] Owner can create a new Admin account with a username; the system generates a temporary password and sets `must_change_password = true`
- [ ] The newly created Admin can log in with the temporary password and is immediately routed into the forced password-change flow (ticket 03)
- [ ] Owner can edit an Admin's username
- [ ] Owner can force-reset an Admin's password (sets a new temporary password and `must_change_password = true` again)
- [ ] Owner can deactivate or delete an Admin account, revoking their access
- [ ] Owner can optionally set an Admin's `employee_id` to link them to an existing Employee record, or leave it unset
- [ ] An Admin account (not an Owner) attempting any of the above actions — via the UI or by calling the service-layer function directly — is denied, both in application code and via RLS policy on the profiles table
- [ ] Integration test: an Admin-role session cannot create/edit/delete another Admin account even when calling the service function directly, and RLS blocks the underlying query
