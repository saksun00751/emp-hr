# 07: Employee CRUD with permission enforcement

**What to build:** full Create/Read/Update/Delete on Employee records, gated by the `employees` resource in the permission matrix (ticket 05). This is the first resource to actually exercise the grant-check function end to end, and RLS enforces the same rule independently as a second layer.

**Blocked by:** 05 (permission matrix)

**Status:** done

- [x] Owner (always) and an Admin granted `employees:create` can create a new Employee record with core details
- [x] Owner and an Admin granted `employees:read` can list all Employees and view a single Employee's full record
- [x] Owner and an Admin granted `employees:update` can update an Employee's record
- [x] Owner and an Admin granted `employees:delete` can delete an Employee record
- [x] An Admin missing a given permission is denied that specific action (with a clear reason), while still being able to perform actions they do have — e.g. read-only access without update/delete works and shows no edit/delete controls
- [x] Denial happens both when calling the service-layer function directly (bypassing the UI) and via RLS on the underlying table
- [x] Integration tests: for each of create/read/update/delete, an Admin with the grant succeeds and an Admin without it is denied and the data is unchanged

## Comments

New migration `20260915063000_employee_crud.sql` adds `public.employees` (name, position, email, phone, start_date — core fields only, per the ticket's "keep it simple" note) and finally adds the FK ticket 04 deferred: `profiles.employee_id references employees(id) on delete set null` (an Admin/Owner account survives the departure of the Employee record it happened to be linked to, rather than being blocked or cascaded away). RLS on `employees` mirrors the permission matrix directly — each of `employees_select`/`_insert`/`_update`/`_delete` checks `is_owner() OR exists(select 1 from permission_grants where admin_id = auth.uid() and resource = 'employees' and action = <op> and granted = true)` — so a raw query bypassing `lib/employees.ts` is subject to the exact same decision `canPerform` would make.

`lib/employees.ts`'s `requireCan` follows ticket 05's `getOwnGrants` pattern: reads the caller's profile, fetches their own grants (skipped for Owners, who short-circuit), and calls `canPerform` before touching the database — a denial throws `PermissionDeniedError` before any query runs.

**A real bug was found and fixed during verification** (this is the one significant deviation from a first-pass implementation): `createEmployee`/`updateEmployee`/`deleteEmployee` originally performed their writes through the *caller's own* client with `.select()` chained (matching tickets 04/05's established pattern). This silently broke create/update/delete for an Admin granted the relevant action but *not* `employees:read` — a combination the acceptance criteria explicitly allow (user story 22 treats actions as independently grantable). Root cause, confirmed empirically against the local Postgres instance (`psql`, simulating `auth.uid()` via `request.jwt.claims` inside an explicit transaction to match PostgREST's semantics): **Postgres RLS requires UPDATE/DELETE targets to also be visible under the table's SELECT policy**, not just the UPDATE/DELETE policy's own USING clause — and INSERT's RETURNING clause has the same requirement. Since `employees_select` requires `employees:read` specifically, an Admin with e.g. only `employees:update` had their WHERE-matched row become invisible to Postgres before the UPDATE could even apply, and — for create — the entire INSERT statement was rolled back because RETURNING couldn't be satisfied.

Fix: `createEmployee`/`updateEmployee`/`deleteEmployee` now perform the actual write via the **service-role client**, but only *after* `requireCan` has already authorized that specific action using the caller's own session — mirroring `lib/admins.ts`'s precedent of using service-role for operations RLS categorically can't reach (there, Auth-API calls; here, this Postgres SELECT-visibility requirement for actions granted without `read`). This does not weaken the "RLS blocks a direct bypass" guarantee: the RLS policies themselves are untouched, so an Admin who skips `lib/employees.ts` and issues `supabase.from("employees").update(...)` directly with *their own* client is still denied exactly as before — see the full reasoning in `lib/employees.ts`'s module docstring. `listEmployees`/`getEmployee` were unaffected (plain SELECT has no such quirk) and still route through the caller's own client, so `employees:read` remains a real RLS gate for reads.

This fix also surfaced a pre-existing gap in ticket 04's own test suite: `tests/integration/admins.test.ts`'s `setAdminEmployeeLink` test used a fake, non-existent UUID for `employee_id` (written before `public.employees` existed) — now that the FK constraint from this ticket is in place, that test was updated to seed a real Employee row via the service-role client first.

UI: `/admin/employees` (linked from `/admin` for everyone, not just Owners, since this resource is gated by grant, not role) — `page.tsx` computes `canCreate`/`canUpdate`/`canDelete` via `canPerform` server-side to decide what to render (create form, per-row edit/delete controls), and separately calls `listEmployees` itself, catching `PermissionDeniedError` to show a clear "you don't have permission" message rather than an empty list (which would incorrectly suggest "no Employees exist"). `EmployeeRow` client component keeps its own row-level edit-mode toggle; `actions.ts` are thin Server Action wrappers around `lib/employees.ts`, no business logic, matching the established pattern.

Verified: `npx supabase db reset` applies cleanly (including the deferred FK); `npm test` → 53/53 passing (41 prior + 12 new, after fixing the one pre-existing test the FK exposed); `npm run lint` clean; `npm run build` succeeds (`/admin/employees` compiles).
