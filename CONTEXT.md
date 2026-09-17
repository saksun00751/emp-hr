# Emp-HR

An internal HR admin system: Owners and Admins manage employee records and public website content through a Next.js + Supabase back office. Employees themselves never log into this system — they are managed as data and consumed by a separate external app.

## Language

**Owner**:
A super-user account with unrestricted access to every resource; there can be more than one. Owners are not subject to the permission matrix — they always have full CRUD everywhere.
_Avoid_: Super admin, root

**Admin**:
An account created by an Owner whose CRUD access to each resource is explicitly granted via the permission matrix. Has no access by default.
_Avoid_: Staff, manager

**Employee**:
A data record managed (CRUD) by Owners/Admins in this system. Has no login/account of its own here — identity and auth for employee-facing use happens entirely in the External App.
_Avoid_: User, staff member (when referring to the record, not a login)

**External App**:
A separate, out-of-scope application that employees use directly. It consumes employee data from this system (via API or direct Supabase access) but owns its own authentication for employees independently of Owner/Admin login.
_Avoid_: Mobile app (may not be mobile), client app

**Permission Matrix**:
The set of grants an Owner assigns to a given Admin, expressed per resource × per CRUD action (e.g. Employees:Update = allowed, Website:Delete = denied). Distinct from a fixed role: every Admin's grants are independently configurable.
_Avoid_: Role, role-based access

**Auth Login**:
Sign-in credential pair of username + password for Owners/Admins only. Employees never use Auth Login.
_Avoid_: Login (ambiguous with Employee login, which doesn't exist here)

**Contact Email**:
An Admin/Owner's real email address, used for human contact only (never for Supabase Auth sign-in). Distinct from the synthetic login email Supabase Auth stores internally.
_Avoid_: Email (ambiguous — always say Contact Email or Auth Login email explicitly)

**Website Content**:
Editable text/image blocks within a fixed, pre-defined set of public pages. A permission-matrix resource. Does not include creating new pages (no page builder).
_Avoid_: CMS, pages (when meaning the whole resource)

**Company Settings**:
Resource covering site-wide, non-page configuration: branding, theme, company info. Distinct from Website Content (which is per-page blocks).

**Vehicle**:
A company-owned car tracked for brand, model, license plate (unique), tax-sticker expiry date, พรบ (compulsory insurance) expiry date, and vehicle type. A permission-matrix resource (`vehicles`) independent from Employees/Departments — Owners grant Admins CRUD on it separately. Retiring one sets `is_active = false`; it is never hard-deleted.
_Avoid_: Company Car (same concept; Vehicle is the canonical term, matching the resource key)

**Vehicle Assignment**:
The single current Employee a Vehicle is issued to, held as a nullable pointer on the Vehicle record itself — not on the Employee. At most one Employee per Vehicle and at most one Vehicle per Employee at any given time. Moving a Vehicle from one Employee straight to another is a single-step overwrite; the rule that requires an explicit unassign first — never an automatic swap — only kicks in when the *target* Employee already holds a *different* Vehicle. No history of past assignments is kept, only the current one — see ADR-0005.
_Avoid_: Vehicle history, assignment log (both imply persisted history, which doesn't exist)

## Decisions log (pending ADRs)

- Single-tenant deployment (one Owner group per deploy), not multi-tenant SaaS.
- Supabase Auth is used for Owner/Admin login via a synthetic per-user email; Contact Email is a separate profile field.
- Admin account management (create/edit/delete/permission-grant of other Admins) is Owner-exclusive and is never itself a grantable permission-matrix resource — prevents privilege escalation.
- Password reset for Admins in phase 1 is Owner-driven (no self-service email-based reset), since Supabase's built-in reset targets the synthetic email, not Contact Email.
- External App integration mechanism (API vs direct Supabase/RLS) is explicitly deferred; only schema + baseline RLS are built now.
- Employees have no `auth.users` row in this system — no login path here under any circumstance.
- Website Content is a fixed set of pre-defined pages with editable blocks (CMS-lite), not a dynamic page builder.
- Admin accounts are created by an Owner with a temporary password, forcing a password change on first login (no email-based invite).
- Website Content permission is a single matrix resource covering all pages (not split per page).
- Single language (Thai) only for phase 1 — no i18n infrastructure.
- Dark mode applies to the admin panel only; the public website is light-mode only.

- Owner/Admin accounts may optionally link to an Employee record via a nullable `employee_id` — not every Admin is required to have one.
- Vehicle type is restricted to a fixed set (รถเก๋ง/กระบะ/ตู้/มอเตอร์ไซค์), not free text — revisit if new categories are needed.
- An Employee's own detail/edit view shows their current Vehicle Assignment read-only; reassignment itself only happens from the Vehicle's own edit form.
- The Vehicle list UI highlights a row when its tax-sticker or พรบ expiry is within 30 days (or already past) — a visual warning only, no automated notifications yet.

## Resolved (previously open)

- Initial set of Website Content pages: Home, About Us, Contact, Careers — settled in ticket 08, seeded as fixed rows in `supabase/migrations/20260915064000_website_content.sql`.
