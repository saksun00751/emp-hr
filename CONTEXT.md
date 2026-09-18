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
A data record managed (CRUD) by Owners/Admins in this system. Has no login/account of its own here in the Auth Login sense (no `auth.users` row, ever) — but as of the Employee App API, this system does verify the Employee App Credential itself for that one purpose (see below).
_Avoid_: User, staff member (when referring to the record, not a login)

**External App**:
A separate application that employees use directly. For Fueling, it owns authentication independently of this system (ADR-0006). For the Employee App API (attendance, leave, payslips, profile), this system owns login and session issuance instead (ADR-0009) — the External App only holds the resulting tokens.
_Avoid_: Mobile app (may not be mobile), client app

**Employee App Credential**:
The username (an Employee's phone number, normalized to bare digits) and password hash held on the `people` record, set by an Admin at Employee creation or reset. As of the Employee App API, this system verifies it directly (bcrypt, ADR-0004/0009) to issue Employee App Access Tokens; Fueling's separate External App Identity Token flow never touches it.
_Avoid_: Employee login, Employee auth (ambiguous with Auth Login, which employees never have)

**External App Identity Token**:
Fueling-specific (ADR-0006). A 15-minute access JWT signed by the External App's own private key after it authenticates an Employee itself, verified offline by the Fueling API with a configured public key. It identifies the Employee by the immutable `person_id`; the Fueling API never trusts an Employee identifier supplied in the request body and authorizes Fueling only while the Employee's employment is probation or active. Refresh sessions remain the External App's own responsibility for Fueling.
_Avoid_: Auth Login, employee_id parameter, Employee App Access Token (a distinct, differently-issued token — see below)

**Employee App Access Token**:
Used by the Employee App API (attendance, leave, payslips, profile — everything except Fueling). A short-lived JWT that, unlike the External App Identity Token, this system itself signs and verifies (HS256, ADR-0009) after verifying an Employee App Credential directly. Paired with an Employee App Refresh Token, a longer-lived opaque credential this system stores only as a hash and can revoke server-side.
_Avoid_: External App Identity Token (Fueling-only), Auth Login, session token

**Permission Preset**:
A reusable, Owner-defined set of grants expressed per resource × per CRUD action (e.g. Employees:Update = allowed). An Admin can receive one Permission Preset, and changes to that preset apply to every Admin using it. It is distinct from an Auth Login role.
_Avoid_: Role, Admin role, Permission Matrix

**Auth Login**:
Sign-in identity and credential pair of username + password for Owners/Admins only. It is always independent from Employee records; an Owner/Admin account is never linked to an Employee. Employees never use Auth Login.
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
A company-owned car tracked for brand, model, license plate (unique), tax-sticker expiry date, พรบ (compulsory insurance) expiry date, and vehicle type. A permission-matrix resource (`vehicles`) independent from Employees/Departments — Owners grant Admins CRUD on it separately. A Vehicle must be unassigned before it can be retired; retiring one sets `is_active = false` and never hard-deletes it.
_Avoid_: Company Car (same concept; Vehicle is the canonical term, matching the resource key)

**Vehicle Assignment**:
The single current Employee a Vehicle is issued to, held as a nullable pointer on the Vehicle record itself — not on the Employee. At most one Employee per Vehicle and at most one Vehicle per Employee at any given time. Moving a Vehicle from one Employee straight to another is a single-step overwrite; the rule that requires an explicit unassign first — never an automatic swap — only kicks in when the *target* Employee already holds a *different* Vehicle. No history of past assignments is kept, only the current one — see ADR-0005.
_Avoid_: Vehicle history, assignment log (both imply persisted history, which doesn't exist)

**Fueling**:
A server-timestamped issue of a self-reported number of litres to the one active company Vehicle currently assigned to an Employee, submitted online through the External App by that Employee. It preserves the Employee name and Vehicle license plate as they were at that time. Creating a Fueling immediately reduces the selected active Fuel Stock Point's stock as one indivisible operation; an Employee without a current Vehicle Assignment cannot create a Fueling or choose a different Vehicle. A Tanker Vehicle may receive Fuel from its own mobile Fuel Stock Point as a Fueling for its engine.
_Avoid_: Employee fuel allowance, unallocated fuel issue

**Fueling Evidence**:
A required photo captured with the External App's camera during a Fueling, showing the dispenser display or meter that supports the reported litres. An existing image cannot be selected from the device library, and the evidence is retained for the lifetime of the Fueling record.
_Avoid_: Vehicle photo, optional attachment

**Fueling Location Evidence**:
The device GPS position captured with a Fueling for later review. It is evidence only and never determines whether the Fueling is accepted.
_Avoid_: Geofence, Fuel Stock Point location

**Fueling Correction Request**:
An Employee's request, submitted within 24 hours, to correct a Fueling's litres or issuing Fuel Stock Point. Employee, Vehicle, evidence, location, and original time cannot be replaced; approval requires both Fuel Records and Fuel Stock update authority and atomically produces an auditable reversal and corrected Fueling only when every affected stock balance remains valid.
_Avoid_: Edit Fueling, delete Fueling

**Fueling Reversal**:
An auditable movement that restores the fuel deducted by an incorrect Fueling without deleting or rewriting that original record.
_Avoid_: Refund, stock edit

**Fueling Submission ID**:
A unique identifier assigned by the External App to one Fueling submission. Retrying the same identifier returns the original outcome and never deducts stock a second time.
_Avoid_: Fueling ID, duplicate detection by matching field values

**Fuel**:
Diesel held and accounted for by the company in litres to two decimal places. The fuel domain currently has only this single fuel type.
_Avoid_: Fuel Product, Fuel Grade (both imply multiple fuel types)

**Fuel Stock Point**:
A capacity-limited physical store from which fuel stock is held and issued. A Fuel Stock Point may be stationary at the company or mobile on a Tanker Vehicle; its available stock can be neither negative nor greater than its capacity, and capacity cannot be reduced below the current balance. Each point has its own low-stock threshold for back-office warning.
_Avoid_: Vehicle (when referring to the fuel tank or its stock), warehouse

**Company Fuel Stock Point**:
The company's single stationary Fuel Stock Point, created automatically when the fuel module is enabled and configured with its real capacity before use. The fuel domain does not support additional stationary stock points or branches.
_Avoid_: Branch Fuel Stock Point, company fuel stock points

**Tanker Vehicle**:
A company Vehicle that carries exactly one mobile Fuel Stock Point. The Fuel Stock Point is created automatically with the Tanker Vehicle and requires a capacity. The Vehicle and its Fuel Stock Point are distinct one-to-one records with distinct responsibilities, and neither can be retired while that Fuel Stock Point holds Fuel.
_Avoid_: Fuel tank, mobile warehouse

**Fuel Receipt**:
Fuel acquired from a supplier and received into the company's stationary Fuel Stock Point, supported by the supplier, document number, document receipt date, litres, Thai-baht unit price to four decimal places, a system-calculated total baht to two decimal places, and a permanently retained image of the delivery or tax document. Stock increases when the Fuel Receipt is posted, never retroactively on its document date. A Supplier's document number can be received only once. Supplier fuel is never received directly into a Tanker Vehicle's Fuel Stock Point, a Fuel Receipt is not an accounts-payable record, and a posted Fuel Receipt cannot be edited or deleted.
_Avoid_: Fuel Transfer, stock adjustment

**Fuel Supplier**:
A registered seller from which the company acquires Fuel. Every Fuel Receipt identifies one Fuel Supplier from the registry rather than using a free-text supplier name.
_Avoid_: Vendor name, free-text supplier

**Fuel Transfer**:
Fuel moved between the Company Fuel Stock Point and a Tanker Vehicle's Fuel Stock Point without changing company ownership. Either direction is allowed, the source decrease and destination increase occur as one indivisible operation, and direct Tanker-to-Tanker transfer is not allowed. A posted Fuel Transfer cannot be edited or deleted.
_Avoid_: Fuel Receipt, Fueling

**Fuel Stock Reversal**:
An auditable movement that neutralizes a posted Fuel Receipt or Fuel Transfer without deleting or rewriting the original record. It changes stock only after approval by a different Owner/Admin with Fuel Stock update authority.
_Avoid_: Edit stock movement, delete stock movement

**Fuel Opening Balance**:
The measured fuel quantity used to establish a Fuel Stock Point's first accountable balance when it enters the system. It is neither a supplier receipt nor a direct edit of the current balance, and it changes stock only after approval by a different Owner/Admin with Fuel Stock update authority.
_Avoid_: Fuel Receipt, manual balance edit

**Fuel Stock Adjustment**:
An auditable correction proposed to reconcile a Fuel Stock Point's recorded balance with a measured physical quantity. It records the difference and its reason without rewriting prior stock movements, and changes stock only after approval by a different Owner/Admin with Fuel Stock update authority.
_Avoid_: Manual balance edit, Fuel Receipt

**Fuel Stock Permission**:
The `fuel_stock` permission-matrix resource governing Fuel Stock Points, Fuel Receipts, Fuel Transfers, Fuel Opening Balances, and Fuel Stock Adjustments.
_Avoid_: Fuel Records Permission

**Fuel Records Permission**:
The `fuel_records` permission-matrix resource governing Fuelings and Fueling Correction Requests, separate from authority to manage fuel stock.
_Avoid_: Fuel Stock Permission

**Worksite**:
A named site location (ไซต์งาน) an Owner/Admin defines for Clock In/Out geofencing. Stored as lat/lng parsed from an admin-supplied Google Maps URL (only the `@lat,lng,zoom` link format is accepted) plus a radius in meters (10–5000) and a per-Worksite `enforce_radius` toggle. A permission-matrix resource (`worksites`) independent from Employees/Departments. Retiring one sets `is_active = false`; it is never hard-deleted.
_Avoid_: Site, Location (ambiguous with the Thai address fields on Employee)

**Home Worksite**:
The one Worksite an Employment is pinned to (`employments.home_worksite_id`), read by Clock In/Out to know which Worksite's lat/lng/radius/`enforce_radius` to check against. An Employment has at most one; an unassigned Employment cannot Clock In. Not a free pick from the active Worksite list — see the Decisions log for why that earlier design was replaced.
_Avoid_: Assigned Worksite, default site

**Clock In / Clock Out**:
An Employee App API action recording arrival/departure, geofence-checked against the Employee's Home Worksite via the immutable `person_id` from their Employee App Access Token — never a Worksite the request itself claims. Exactly one Clock In/Clock Out pair may be open (not yet clocked out) per Employee at any time, regardless of calendar date, enforced at the database level (`attendance_records`).
_Avoid_: Check-in/check-out, punch, Attendance (the record; use this for the action)

## Decisions log

- Single-tenant deployment (one Owner group per deploy), not multi-tenant SaaS.
- Supabase Auth is used for Owner/Admin login via a synthetic per-user email; Contact Email is a separate profile field.
- Admin account and Permission Preset management is Owner-exclusive and is never itself a grantable resource — prevents privilege escalation.
- Password reset for Admins in phase 1 is Owner-driven (no self-service email-based reset), since Supabase's built-in reset targets the synthetic email, not Contact Email.
- External App Fueling integration uses a server API; the integration mechanism for all other domains remains deferred.
- Fueling API identity is a 15-minute External App JWT verified with a public key; see ADR-0006.
- Employee App API identity (all domains except Fueling) is a self-issued Employee App Access Token this system both signs and verifies (HS256), distinct from Fueling's externally-signed model; see ADR-0009.
- Attendance (Clock In/Out) is built and enforced in this system, not the External App — this system now geofences against each Employment's single Home Worksite.
- Fuel stock is an immutable atomic ledger with idempotent Fueling submissions; see ADR-0007.
- Tanker Vehicle carries a separate one-to-one mobile Fuel Stock Point; see ADR-0008.
- Employees have no `auth.users` row in this system — no login path here under any circumstance.
- Website Content is a fixed set of pre-defined pages with editable blocks (CMS-lite), not a dynamic page builder.
- Admin accounts are created by an Owner with a temporary password, forcing a password change on first login (no email-based invite).
- Website Content permission is a single matrix resource covering all pages (not split per page).
- Single language (Thai) only for phase 1 — no i18n infrastructure.
- Dark mode applies to the admin panel only; the public website is light-mode only.

- Owner/Admin Auth Login accounts and Employee records are separate identities with no relationship between them.
- Employee App Credential's password hash is generated with bcrypt at the application layer (not pgcrypto, not Supabase Auth) since Employees have no `auth.users` row — see ADR-0004.
- Employee App Credential username (normalized phone number) uniqueness is enforced only among non-anonymized `people` records; an anonymized Employee's phone number may be reused by a later Employee.
- Employment status (suspended/terminated) blocks Employee App API login (`probation`/`active` only) as of the Employee App API; still irrelevant to Fueling's separate External App Identity Token flow, which checks status at authorization time instead (ADR-0006).
- Vehicle type is restricted to a fixed set (รถเก๋ง/กระบะ/ตู้/มอเตอร์ไซค์), not free text — revisit if new categories are needed.
- An Employee's own detail/edit view shows their current Vehicle Assignment read-only; reassignment itself only happens from the Vehicle's own edit form.
- The Vehicle list UI highlights a row when its tax-sticker or พรบ expiry is within 30 days (or already past) — a visual warning only, no automated notifications yet.
- ~~Worksite data is config-only in this system ... check-in/out itself and radius enforcement are the External App's responsibility ... no API is built for this yet.~~ Superseded: this system now builds and enforces Clock In/Out itself against each Employment's Home Worksite (Employee App API) — see the Home Worksite / Clock In / Clock Out terms above.
- Google Maps URL parsing for a Worksite only accepts the `@lat,lng,zoom` link format; other formats (`?q=`, place-ID links) are rejected at input time — revisit if admins commonly paste incompatible link shapes.
- ~~A Worksite has no relationship to Employees (no assignment) — the External App is expected to let the Employee pick a Worksite at check-in time from the active list.~~ Superseded: an Employment is now pinned to one Home Worksite, and this system builds Clock In/Out itself (Employee App API) rather than deferring it to the External App — see the Home Worksite / Clock In / Clock Out terms above. A free pick-any-active-Worksite design would make the radius check meaningless (an Employee could always "clock in" at whichever active Worksite they're standing near).

## Resolved (previously open)

- Initial set of Website Content pages: Home, About Us, Contact, Careers — settled in ticket 08, seeded as fixed rows in `supabase/migrations/20260915064000_website_content.sql`.
