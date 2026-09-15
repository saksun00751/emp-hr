# 11: Owner/Admin optional link to an Employee record

**What to build:** an Owner or Admin whose profile has `employee_id` set (ticket 04 allows setting this) can see their own linked Employee record's HR details (name, position) from their own profile view. Accounts with no link work normally with no such section shown.

**Blocked by:** 04 (Owner manages Admin accounts), 07 (Employee CRUD)

**Status:** ready-for-agent

- [ ] An Owner/Admin profile view shows the linked Employee's name and position when `employee_id` is set
- [ ] An Owner/Admin profile view shows no Employee section (not an error or empty box) when `employee_id` is unset
- [ ] Deleting an Employee record that is linked from a profile does not crash the app; the profile's `employee_id` is cleared or the deletion is blocked (pick one behavior and apply it consistently — document the choice in the PR)
- [ ] Integration test: linking, viewing, and unlinking an Employee from a profile all behave as specified
