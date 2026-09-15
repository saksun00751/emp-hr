# 07: Employee CRUD with permission enforcement

**What to build:** full Create/Read/Update/Delete on Employee records, gated by the `employees` resource in the permission matrix (ticket 05). This is the first resource to actually exercise the grant-check function end to end, and RLS enforces the same rule independently as a second layer.

**Blocked by:** 05 (permission matrix)

**Status:** ready-for-agent

- [ ] Owner (always) and an Admin granted `employees:create` can create a new Employee record with core details
- [ ] Owner and an Admin granted `employees:read` can list all Employees and view a single Employee's full record
- [ ] Owner and an Admin granted `employees:update` can update an Employee's record
- [ ] Owner and an Admin granted `employees:delete` can delete an Employee record
- [ ] An Admin missing a given permission is denied that specific action (with a clear reason), while still being able to perform actions they do have — e.g. read-only access without update/delete works and shows no edit/delete controls
- [ ] Denial happens both when calling the service-layer function directly (bypassing the UI) and via RLS on the underlying table
- [ ] Integration tests: for each of create/read/update/delete, an Admin with the grant succeeds and an Admin without it is denied and the data is unchanged
