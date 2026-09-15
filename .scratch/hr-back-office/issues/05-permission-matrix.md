# 05: Permission matrix (schema + grant-check + Owner UI)

**What to build:** the Permission Matrix from CONTEXT.md — a per-Admin, per-resource, per-action grant table that Owners view and edit, plus the grant-check function that every future resource's CRUD will call before acting. Owners always pass every check regardless of matrix contents.

**Blocked by:** 04 (Owner manages Admin accounts)

**Status:** ready-for-agent

- [ ] Schema exists keyed by (admin profile id, resource, action) → boolean grant, for resources `employees`, `website_content`, `company_settings` and actions `create`, `read`, `update`, `delete`
- [ ] Owner sees a matrix UI: rows are Admins, columns are resource×action, each cell toggleable
- [ ] Toggling a cell persists immediately and is reflected on reload
- [ ] A freshly created Admin (ticket 04) starts with no grants (all cells false) and the matrix UI reflects that without erroring
- [ ] A pure grant-check function exists (`lib/permissions.ts`) that, given an admin id, resource, and action, returns allow/deny by reading the matrix — with fast unit tests covering: granted, not granted, unknown admin, and the Owner-role short-circuit (always allow)
- [ ] An Admin (not Owner) attempting to view or edit the permission matrix via the UI or service function directly is denied, both in application code and via RLS
- [ ] Integration test: toggling a grant for an Admin changes what the grant-check function returns for that admin/resource/action

**Note:** this ticket does not yet enforce the matrix against any real resource (Employees, Website Content, Company Settings) — that enforcement is exercised for the first time in tickets 07, 08, and 10 when each resource's CRUD calls into this grant-check function.
