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
A separate application that employees use directly. For the Employee App API (attendance, leave, payslips, profile), this system owns login and session issuance (ADR-0009) — the External App only holds the resulting tokens.
_Avoid_: Mobile app (may not be mobile), client app

**Employee App Credential**:
The username (an Employee's phone number, normalized to bare digits) and password hash held on the `people` record, set by an Admin at Employee creation or reset. As of the Employee App API, this system verifies it directly (bcrypt, ADR-0004/0009) to issue Employee App Access Tokens.
_Avoid_: Employee login, Employee auth (ambiguous with Auth Login, which employees never have)

**Employee App Access Token**:
Used by the Employee App API (attendance, leave, payslips, profile). A short-lived JWT that this system itself signs and verifies (HS256, ADR-0009) after verifying an Employee App Credential directly. Paired with an Employee App Refresh Token, a longer-lived opaque credential this system stores only as a hash and can revoke server-side.
_Avoid_: Auth Login, session token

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

**Fuel Type**:
A kind of fuel the company stocks (e.g. ดีเซล, แก๊สโซฮอล์ 95), managed by admins. Each Fuel Depot holds exactly one Fuel Type, fixed once the depot has records.
_Avoid_: Fuel grade, product

**Fuel Depot**:
An admin-created, capacity-limited place where fuel is stored (คลังน้ำมัน). Holds one Fuel Type, a low-stock threshold and an opening balance. Its balance is always derived: opening balance + Fuel Receipts + Fuel Transfers in − Fuel Issues − Fuel Transfers out, and must stay between zero and capacity after every change. A depot with any receipt, issue or transfer is deactivated, never deleted. An admin may assign Employees to a depot as its keepers (see Fuel Depot Keeper).
_Avoid_: Fuel Stock Point, warehouse, tank

**Fuel Receipt**:
Fuel bought from a supplier and received into one Fuel Depot: litres, Thai-baht unit price (4 decimals) with a system total (2 decimals), receipt date/time, optional free-text supplier name, optional document number (duplicates warn but are allowed), optional document file and note. Recorded either by back-office staff (`recorded_via = admin`) or by a Fuel Depot Keeper through the Employee App (`recorded_via = app`, final at once, with a unit price, 1 to 3 document photos and idempotent on a client request id). Editable and deletable by back-office staff only; every change is audited.
_Avoid_: Fuel Supplier registry, stock adjustment

**Fuel Issue**:
Fuel dispensed from one Fuel Depot into one active company Vehicle, recorded either by back-office staff (`recorded_via = admin`) or by the Employee themselves through the Employee App (`recorded_via = app`, final at once, no confirmation step): receiving Employee (defaults to the Vehicle's assignee), date/time, litres, optional odometer or engine-hours reading, optional photo and note. An app-recorded issue also carries meter before/after (litres must equal the difference) and 1 to 3 evidence photos, and is idempotent on a client request id. Editable and deletable by back-office staff only; every change is audited.
_Avoid_: Fueling, fuel allowance

**Fuel Transfer**:
Fuel moved from one active Fuel Depot to another active depot of the same Fuel Type in one step (ADR-0012, keepers by ADR-0013): date/time, litres, optional note, and for app-recorded transfers meter before/after at the source dispenser and 1 to 3 photos. Final when recorded; editable and deletable by back-office staff only, audited. Both depots must stay between zero and capacity, and a depot's balance counts transfers in and out. Back-office staff may transfer between any two depots of the same Fuel Type in either direction; through the Employee App only a Fuel Depot Keeper may transfer, and only into a depot they keep (`to_depot_id` in the request must be one of theirs).
_Avoid_: Stock adjustment, Fuel Issue to a depot

**Fuel Depot Keeper**:
An Employee an admin assigned to a Fuel Depot (ADR-0013). A depot may have many keepers and an Employee may keep several depots. Through the Employee App a keeper sees the depot menu, may receive fuel into the depots they keep (Fuel Receipt with price) and may transfer fuel into them from another depot of the same Fuel Type. A keeper may not transfer out, edit or delete records, or act on depots they do not keep. Fuel Issues stay open to every Employee. Replaces the earlier vehicle link (a depot as a Vehicle's cargo tank).
_Avoid_: Depot owner, depot manager, Vehicle-linked Fuel Depot

**Fuel Audit Log**:
The record of every insert, update and delete on Fuel Types, Fuel Depots, Fuel Receipts, Fuel Issues and Fuel Transfers, with old and new values and the acting admin. It is the only history of edited or deleted fuel records.
_Avoid_: Ledger, reversal

**Fuel Stock Permission**:
The `fuel_stock` permission-matrix resource governing Fuel Types, Fuel Depots, Fuel Receipts and Fuel Transfers.
_Avoid_: Fuel Records Permission

**Fuel Records Permission**:
The `fuel_records` permission-matrix resource governing Fuel Issues and per-vehicle fuel history.
_Avoid_: Fuel Stock Permission

**Expense Category**:
An admin-managed category of expense (หมวดค่าใช้จ่าย, e.g. ค่าเดินทาง, ค่าอาหาร) shown in the Employee App's expense form. Ordered by `sort_order`, deactivated to hide it from the app, and hard-deleted only while no Expense Claim uses it. Governed by the `expenses` permission-matrix resource.

**Expense Claim**:
An Employee's request, made in the Employee App (เบิกค่าใช้จ่าย), to be reimbursed for money already spent — there are no advances. Carries an Expense Category, the expense date (not in the future), a required amount in baht (> 0), a description and 1–6 photos (at least one receipt is required); idempotent on a client request id. Status runs pending → approved | rejected (back office decides; a rejection needs a reason the Employee sees) or cancelled (by the Employee, only while pending).
_Avoid_: Advance, cash advance

**Repair Type**:
An admin-managed category of repair (ประเภทการซ่อม, e.g. รถประจำตัว, เครื่องจักร) shown as a chip in the Employee App. A type with `requires_vehicle` makes the Employee pick a company Vehicle instead of typing the item. Types are ordered by `sort_order`, deactivated to hide them from the app, and hard-deleted only while no Repair Request uses them. Governed by the `repairs` permission-matrix resource.
_Avoid_: Repair category

**Repair Request**:
An Employee's request, made in the Employee App (แจ้งซ่อม), for the company to approve the cost of a repair — an expense approval like a Leave Request, not a repair-shop job. Carries a Repair Type, the equipment (a company Vehicle or a typed name), a report date (not in the future), a required cost in baht (> 0), a description and up to 6 photos (quotes, damage); idempotent on a client request id. Status runs pending → approved | rejected (back office decides; a rejection needs a reason the Employee sees) or cancelled (by the Employee, only while pending). Nothing tracks who performs the repair or its progress.
_Avoid_: Ticket, work order, repair job

**Worksite**:
A named site location (ไซต์งาน) an Owner/Admin defines for Clock In/Out geofencing. Stored as lat/lng parsed from an admin-supplied Google Maps URL (only the `@lat,lng,zoom` link format is accepted) plus a radius in meters (10–5000) and a per-Worksite `enforce_radius` toggle. A permission-matrix resource (`worksites`) independent from Employees/Departments. Retiring one sets `is_active = false`; it is never hard-deleted.
_Avoid_: Site, Location (ambiguous with the Thai address fields on Employee)

**Home Worksite**:
The Worksite an Employment normally works at (`employments.home_worksite_id`). An Employment has at most one. As of 2026-09-24 it no longer decides where Clock In is checked — the Employee selects the Worksite (see Clock In / Clock Out); the Home Worksite is only listed first and flagged `isHome` in the app's picker.
_Avoid_: Assigned Worksite, default site

**Clock In / Clock Out**:
An Employee App API action recording arrival/departure. At Clock In the Employee selects an active Worksite (`worksite_id`, from GET /attendance/worksites) and the geofence is checked against that Worksite's lat/lng/radius/`enforce_radius`; At Clock Out the Employee selects a Worksite again (it may differ — e.g. finishing the day at another site); it is geofenced the same way and stored as `clock_out_worksite_id`. Identity always comes from the immutable `person_id` in the Employee App Access Token. Exactly one Clock In/Clock Out pair may be open (not yet clocked out) per Employee at any time, regardless of calendar date, enforced at the database level (`attendance_records`).
_Avoid_: Check-in/check-out, punch, Attendance (the record; use this for the action)

## Decisions log

- Single-tenant deployment (one Owner group per deploy), not multi-tenant SaaS.
- Supabase Auth is used for Owner/Admin login via a synthetic per-user email; Contact Email is a separate profile field.
- Admin account and Permission Preset management is Owner-exclusive and is never itself a grantable resource — prevents privilege escalation.
- Password reset for Admins in phase 1 is Owner-driven (no self-service email-based reset), since Supabase's built-in reset targets the synthetic email, not Contact Email.
- Employee App API identity is a self-issued Employee App Access Token this system both signs and verifies (HS256); see ADR-0009.
- Fuel depot balances are derived from editable receipts/issues/transfers with a trigger-written audit log; see ADR-0010.
- Fuel transfers between same-type depots (a truck's cargo tank, separate from its engine tank) replace ADR-0010's original "no transfers" rule; see ADR-0012.
- Fuel depot keepers (employees assigned to a depot by an admin) replace ADR-0012's depot-vehicle link and may also receive fuel from suppliers through the Employee App; see ADR-0013.
- Attendance (Clock In/Out) is built and enforced in this system, not the External App — this system now geofences against each Employment's single Home Worksite.
- Employees have no `auth.users` row in this system — no login path here under any circumstance.
- Website Content is a fixed set of pre-defined pages with editable blocks (CMS-lite), not a dynamic page builder.
- Admin accounts are created by an Owner with a temporary password, forcing a password change on first login (no email-based invite).
- Website Content permission is a single matrix resource covering all pages (not split per page).
- Single language (Thai) only for phase 1 — no i18n infrastructure.
- Dark mode applies to the admin panel only; the public website is light-mode only.

- Owner/Admin Auth Login accounts and Employee records are separate identities with no relationship between them.
- Employee App Credential's password hash is generated with bcrypt at the application layer (not pgcrypto, not Supabase Auth) since Employees have no `auth.users` row — see ADR-0004.
- Employee App Credential username (normalized phone number) uniqueness is enforced only among non-anonymized `people` records; an anonymized Employee's phone number may be reused by a later Employee.
- Employment status (suspended/terminated) blocks Employee App API login (`probation`/`active` only) as of the Employee App API.
- Vehicle type is restricted to a fixed set (รถเก๋ง/กระบะ/ตู้/มอเตอร์ไซค์), not free text — revisit if new categories are needed.
- An Employee's own detail/edit view shows their current Vehicle Assignment read-only; reassignment itself only happens from the Vehicle's own edit form.
- The Vehicle list UI highlights a row when its tax-sticker or พรบ expiry is within 30 days (or already past) — a visual warning only, no automated notifications yet.
- ~~Worksite data is config-only in this system ... check-in/out itself and radius enforcement are the External App's responsibility ... no API is built for this yet.~~ Superseded: this system now builds and enforces Clock In/Out itself against each Employment's Home Worksite (Employee App API) — see the Home Worksite / Clock In / Clock Out terms above.
- Google Maps URL parsing for a Worksite only accepts the `@lat,lng,zoom` link format; other formats (`?q=`, place-ID links) are rejected at input time — revisit if admins commonly paste incompatible link shapes.
- ~~A Worksite has no relationship to Employees (no assignment) — the External App is expected to let the Employee pick a Worksite at check-in time from the active list.~~ Superseded: an Employment is now pinned to one Home Worksite, and this system builds Clock In/Out itself (Employee App API) rather than deferring it to the External App — see the Home Worksite / Clock In / Clock Out terms above. A free pick-any-active-Worksite design would make the radius check meaningless (an Employee could always "clock in" at whichever active Worksite they're standing near).

- 2026-09-24: Clock In uses an Employee-selected Worksite instead of the Home Worksite (product-owner request, V-Connect app). Trade-off accepted knowingly: the geofence now proves the Employee is at *an* active company Worksite, not at *their* Worksite. Mitigations: only active Worksites are selectable, the server validates the chosen id and checks the radius against that Worksite (`enforce_radius` still applies per site), and each record keeps the chosen `worksite_id` for review in /admin/attendance. Revisit with a per-Employment allowed-Worksites list if Employees misuse the choice. This supersedes the "Superseded … pinned to one Home Worksite" note above for Clock In.

## Resolved (previously open)

- Initial set of Website Content pages: Home, About Us, Contact, Careers — settled in ticket 08, seeded as fixed rows in `supabase/migrations/20260915064000_website_content.sql`.
