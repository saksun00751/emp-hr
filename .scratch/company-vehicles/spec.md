Status: ready-for-agent

# Company Vehicles

## Problem Statement

The company issues cars to employees (e.g. sales staff), but there's no system of record for which car exists, its compliance dates (tax sticker, พรบ/compulsory insurance), or who currently has which car. Today this lives in someone's head or a spreadsheet, with no link back to the Employee record and no way to see at a glance which cars are about to go out of compliance.

## Solution

Add a new admin-managed **Vehicle** resource to the existing HR back office, alongside Employees and Departments:

- Owners/Admins with the right grant can create, list, edit, and retire Vehicles (brand, model, license plate, vehicle type, tax-sticker expiry, พรบ expiry).
- Each Vehicle can be assigned to at most one Employee at a time; an Admin can reassign it at any time from the Vehicle's own screen. No history of past assignments is kept — only who has it now.
- The Vehicle list highlights any Vehicle whose tax sticker or พรบ is expiring soon or already expired.
- An Employee's own detail/edit view shows which Vehicle (if any) they currently have, read-only.
- This is its own permission-matrix resource (`vehicles`), independent from Employees/Departments, so an Owner can grant it to Admins selectively.

## User Stories

### Vehicle CRUD

1. As an Owner or an Admin granted `vehicles:create`, I want to add a new Vehicle with its brand, model, license plate, vehicle type, tax-sticker expiry date, and พรบ expiry date, so that it's tracked in the system as soon as the company acquires it.
2. As an Owner or an Admin granted `vehicles:read`, I want to view a list of all active Vehicles, so that I can see the company's fleet at a glance.
3. As an Owner or an Admin granted `vehicles:read`, I want to view a single Vehicle's full details, so that I can check its compliance dates and current assignment.
4. As an Owner or an Admin granted `vehicles:update`, I want to edit a Vehicle's details (brand, model, license plate, vehicle type, expiry dates), so that records stay current as things change (e.g. renewed tax sticker).
5. As an Owner or an Admin granted `vehicles:delete`, I want to retire a Vehicle that's no longer in the fleet (sold, written off), so that it stops showing up in active lists.
6. As an Owner or an Admin without a given Vehicle permission, I want to be denied that specific action (with a clear reason) while other granted actions keep working, so that permissions are as precise here as they are for Employees.
7. As the system, I want every CRUD operation on Vehicles to check the permission matrix before executing, and RLS to enforce the same rule independently, so that permissions can't be bypassed by calling the underlying table directly.
8. As an Owner, I want my own account to never be restricted by the Vehicle permission grants, so that I always retain full access regardless of what's configured.

### Vehicle type

9. As an Owner or a permitted Admin, I want to pick a Vehicle's type from a fixed list (รถเก๋ง / กระบะ / ตู้ / มอเตอร์ไซค์), so that the fleet is categorized consistently rather than free text drifting over time.

### License plate uniqueness

10. As an Owner or a permitted Admin, I want the system to reject a new or edited Vehicle whose license plate matches another active Vehicle's, so that two fleet records never represent the same physical car by mistake.

### Vehicle ↔ Employee assignment

11. As an Owner or an Admin granted `vehicles:update`, I want to assign a Vehicle to a specific Employee, so that it's clear who currently has which car.
12. As an Owner or an Admin granted `vehicles:update`, I want to unassign a Vehicle from its current Employee (leaving it unassigned/available), so that a car returning to the pool is reflected in the system.
13. As an Owner or an Admin granted `vehicles:update`, I want to reassign a Vehicle directly from one Employee to another, so that changing who drives a car doesn't require two separate steps done perfectly in order.
14. As an Owner or an Admin, I want to be blocked with a clear error if I try to assign a Vehicle to an Employee who already has a different Vehicle assigned, so that no Employee ends up silently double-booked — I have to explicitly free up their current Vehicle first.
15. As an Owner or an Admin, I want a newly created Vehicle to start out unassigned, so that I can add cars to the fleet before deciding who gets them.
16. As an Owner or an Admin, I want to be blocked with a clear error if I try to retire or delete a Vehicle that's still assigned to an Employee, so that I don't lose track of "who has this car" by deleting the record out from under them.
17. As an Owner or a permitted Admin viewing an Employee's own detail/edit page, I want to see which Vehicle (if any) they currently have, read-only, so that I don't have to cross-reference the Vehicle list separately.
18. As the system, I want no history of past Vehicle↔Employee assignments to be kept — only the current one — so that reassignment stays a simple, single-step overwrite (see ADR-0005; this is a deliberate simplicity-over-auditability trade-off, not an oversight).

### Compliance expiry warnings

19. As an Owner or a permitted Admin viewing the Vehicle list, I want any Vehicle whose tax-sticker or พรบ expiry date is within 30 days (or already past) to be visually highlighted, so that I notice upcoming renewals without having to check every date by hand.
20. As an Owner or a permitted Admin, I want this to be a visual cue only (no email/SMS notification), so that expectations match what's actually being built in this pass.

## Implementation Decisions

- **New permission-matrix resource**: `vehicles`, added to `lib/permissions.ts`'s `RESOURCES` and the `permission_grants_resource_check` DB constraint, with its own `create`/`read`/`update`/`delete` grants — same shape as `departments`, not folded into the `employees` resource.
- **Schema**: new `vehicles` table — `brand`, `model`, `license_plate` (unique among active rows), `vehicle_type` (fixed enum: sedan/pickup/van/motorcycle — Thai labels รถเก๋ง/กระบะ/ตู้/มอเตอร์ไซค์), `tax_expiry_date`, `insurance_expiry_date` (พรบ), `is_active` (default true — retiring sets this false, never a hard delete, same pattern as `departments`/`department_positions`), `assigned_employee_id` (nullable FK to the Employee/`people` table).
- **Assignment ownership**: the FK lives on the Vehicle row (`assigned_employee_id`), not on the Employee — the Vehicle is the thing being managed/reassigned from its own screen. This breaks from this codebase's usual "assignee holds the pointer" convention (e.g. `employments.department_id`), so it's recorded as ADR-0005 alongside the no-history decision.
- **1:1 enforcement**: a partial unique index on `vehicles.assigned_employee_id` (excluding nulls) ensures one Employee can't be assigned two Vehicles at once. Assigning an already-assigned Employee to a different Vehicle is a rejected write (friendly error), never an automatic unassign-and-swap.
- **Retirement guard**: retiring (`is_active = false`) or deleting a Vehicle currently assigned to an Employee is rejected until it's unassigned first.
- **No assignment history table**: reassigning simply overwrites `assigned_employee_id`; the previous value is not preserved anywhere (ADR-0005).
- **Employee-side read-only display**: the existing Employee detail/edit surface gains a read-only "current Vehicle" field, derived by looking up the Vehicle row(s) where `assigned_employee_id` matches — no new field on the Employee/`people` table itself.
- **Expiry-warning threshold**: 30 days, defined as a constant near the pure date-comparison helper (see Testing Decisions) so it's easy to find and change later; not user-configurable in this pass.
- **License plate validation**: uniqueness only (among active Vehicles) — no format/regex validation, consistent with this codebase's existing lack of phone-number format validation prior to the Employee App Credential work.

## Testing Decisions

- **Primary seam**: a new `lib/vehicles.ts` service module, following the exact shape of `lib/departments.ts` — a `requireCan(supabase, action)` wrapper around `requirePermission(supabase, "vehicles", action)`, plain async CRUD functions, service-role client for the actual write (same SELECT-visibility-on-RETURNING reasoning already documented in `lib/employees.ts`/`lib/departments.ts`), Postgres unique/FK-violation codes mapped to friendly Thai errors.
- **Integration tests** call `lib/vehicles.ts`'s functions directly against a real local Supabase instance (`supabase start`), no mocking — same pattern as `tests/integration/departments.test.ts`/`employees.test.ts`. Cover: CRUD success/denial per permission grant (both service-layer `PermissionDeniedError` and a direct RLS-bypassing query), license-plate uniqueness rejection, assign/unassign/reassign, the double-booking rejection, and the retire-while-assigned rejection.
- **Pure-logic unit tests**: a small new module (e.g. `lib/vehicle-expiry.ts`) holding the "is this date within N days or past" comparison as a pure function with no I/O, unit-tested the same way `lib/employee-credentials.ts`'s `normalizePhoneToUsername`/`validateAppPassword` were — fast, no database, exercised directly with fixed dates rather than `Date.now()`.
- Good tests here assert observable behavior (e.g. "assigning a Vehicle to an Employee who already has one is rejected and the original assignment is unchanged in the database"), not implementation details like which exact SQL ran.
- UI/rendering tests (browser-level, visual — including whether the red highlight actually renders) are out of scope for automated tests in this pass; verify that one manually.

## Out of Scope

- Any notification mechanism (email/SMS/push) for upcoming expiry — visual list highlighting only.
- Assignment history / audit trail of past Vehicle↔Employee pairings (ADR-0005 — explicitly decided against for this pass).
- Vehicle maintenance records, mileage tracking, fuel logs, or any other fleet-management feature beyond the fields listed.
- Vehicle type categories beyond the fixed four (รถเก๋ง/กระบะ/ตู้/มอเตอร์ไซค์) — adding a fifth type is a schema/enum change, not covered here.
- License-plate format validation (Thai plate format rules) — uniqueness only.
- Any integration with the External App (out of scope for this system generally, per CONTEXT.md) — Vehicle data is not exposed there in this pass.
- A vehicle "pool" workflow beyond simple assign/unassign (e.g. booking/reservation for shared-use cars) — this spec only covers exclusive 1:1 assignment.

## Further Notes

- Domain vocabulary: `CONTEXT.md`'s **Vehicle** and **Vehicle Assignment** terms (added during this feature's grilling session) — use these terms, not "Company Car" or "assignment history," in tickets and code.
- Relevant ADR: `docs/adr/0005-vehicle-assignment-pointer-no-history.md` (FK direction + no-history decision).
- Closest existing precedent to model the implementation on: `lib/departments.ts` + `app/admin/departments/` (standalone permission-matrix resource, `is_active` soft-delete, nav entry in `app/admin/layout.tsx` gated on `canPerform(profile, "vehicles", "read", grants)`).
- The Employee App Credential feature (phone-as-username, generated password for the External App) was grilled and implemented earlier in this codebase's history but is unrelated to this spec — no dependency either direction.
