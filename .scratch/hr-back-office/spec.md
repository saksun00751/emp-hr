Status: ready-for-agent

# HR Back Office

## Problem Statement

The company has no internal system for Owners and Admins to manage employee records, control who on staff can see or change what, or edit the content of the company website. Today this would all require either manual spreadsheets or ad-hoc database access, with no way to safely delegate day-to-day work to Admins without either over-trusting them or blocking on the Owner for everything.

## Solution

Build a single-tenant Next.js + Supabase back office where:

- **Owners** have unrestricted access to everything and are the only ones who can create/edit/delete **Admin** accounts and grant them permissions.
- **Admins** log in with a username + password and can only perform the Create/Read/Update/Delete actions on each resource (Employees, Website Content, Company Settings) that an Owner has explicitly granted them.
- **Employee** records are managed here as data (full CRUD) but employees themselves never log into this system — their own access happens in a separate External App that is out of scope for this build.
- The public-facing company website's content (a fixed set of pages) and site-wide settings (branding, theme) are editable from the same back office, subject to the same permission system.
- The admin panel supports light/dark theme; the public website is light-mode only.

## User Stories

### Authentication & accounts

1. As an Owner, I want to log in with a username and password, so that I can access the back office without needing to remember an email address.
2. As an Admin, I want to log in with a username and password, so that I can access only the parts of the system I've been granted.
3. As an Owner, I want to create a new Admin account by setting a username and an initial temporary password, so that I can onboard a new team member without needing their personal email.
4. As a new Admin, I want to be forced to set a new password the first time I log in with my temporary password, so that the Owner never knows my real password.
5. As an Owner, I want to edit an Admin's username or force-reset their password, so that I can recover their access if they're locked out (since there's no self-service email-based reset in this phase).
6. As an Owner, I want to deactivate or delete an Admin account, so that I can revoke access when someone leaves.
7. As an Owner or Admin, I want to set my own Contact Email on my profile, so that colleagues can reach me by email even though I don't log in with it.
8. As an Owner, I want there to be no way to delegate Admin-account management to another Admin, so that no Admin can escalate their own or another Admin's privileges.
9. As an Owner, I want to optionally link my own or an Admin's account to an Employee record, so that our own HR data (name, position) is connected to our system login when we are also employees of the company.
10. As an Owner or Admin without an Employee link, I want the system to work normally, so that non-employee or external Admins aren't forced into having an Employee record.

### Permission matrix

11. As an Owner, I want to view a matrix of every Admin against every resource (Employees, Website Content, Company Settings) and every action (Create, Read, Update, Delete), so that I can see at a glance who can do what.
12. As an Owner, I want to toggle any individual Admin/resource/action cell in the permission matrix, so that I can grant or revoke access precisely.
13. As an Admin, I want to be denied access (with a clear message) when I attempt an action I don't have permission for, so that I understand why I can't proceed rather than seeing a confusing error.
14. As an Admin with no permissions granted yet, I want to see an empty/read-only view rather than errors, so that a freshly created account isn't broken by default.
15. As the system, I want every CRUD operation on Employees, Website Content, and Company Settings to check the permission matrix before executing, so that permissions can never be bypassed by calling the underlying data functions directly from a different UI surface.
16. As an Owner, I want my own account to never appear as restricted by the permission matrix, so that I always retain full access regardless of what's configured.

### Employee management

17. As an Owner or permitted Admin, I want to create a new Employee record with their core details, so that they're tracked in the system as soon as they join.
18. As an Owner or permitted Admin, I want to view a list of all Employee records, so that I can browse who's currently tracked.
19. As an Owner or permitted Admin, I want to view a single Employee's full record, so that I can see their details.
20. As an Owner or permitted Admin, I want to update an Employee's record, so that changes (role, details) stay current.
21. As an Owner or permitted Admin, I want to delete an Employee record, so that departed employees can be removed.
22. As an Owner or Admin without Update permission on Employees, I want to still be able to view records if I have Read permission, so that read-only access is genuinely read-only, not all-or-nothing.

### Website content

23. As an Owner or permitted Admin, I want to view the list of fixed public-facing pages, so that I know what's editable.
24. As an Owner or permitted Admin, I want to edit the content blocks (text/images) within a given page, so that the public website stays current.
25. As an Owner or permitted Admin, I want to see a live/staged preview of a page's changes before they go live to the public, so that I don't publish mistakes. *(Note: whether "publish" is a distinct step from "save" is an open question for `/to-tickets` to resolve at implementation-detail level; the permission model treats both under the Website Content resource's Update action.)*
26. As a visitor to the public website, I want to see the current published content of each page, so that I get accurate information about the company.
27. As an Owner or Admin, I want the public website to always render in light mode, so that visitors get a consistent experience regardless of the back office's theme setting.

### Company settings

28. As an Owner or permitted Admin, I want to edit site-wide branding (logo, company name) and theme configuration, so that the company's public identity stays current.
29. As an Owner or Admin, I want Company Settings to be a distinct permission resource from Website Content, so that an Admin can be trusted with page content but not with site-wide branding, or vice versa.

### Theming

30. As an Owner or Admin, I want to toggle dark mode in the admin panel, so that I can work comfortably in low light.
31. As an Owner or Admin, I want my theme preference to persist across sessions, so that I don't have to reset it every time I log in.

## Implementation Decisions

- **Auth**: Supabase Auth is the identity provider for Owner/Admin accounts only (see ADR-0001). Each account's Supabase Auth `email` is a synthetic, never-emailed value derived from its username (e.g. `<username>@internal.local`); a separate `contact_email` field on the account's profile holds the real address for human contact. Login takes a username, resolves it to the synthetic email server-side, then calls Supabase Auth's normal sign-in with that email + the submitted password.
- **Account roles**: two account kinds exist in `auth.users`-backed profiles: `owner` and `admin`. There is no `employee` account kind — Employee is a plain data table with no relationship to `auth.users` (see ADR-0003's sibling decision in CONTEXT.md: Employees never authenticate here).
- **Admin creation**: Owner-only action. Creates the profile row + Supabase Auth user with a temporary password and a `must_change_password` flag; first successful login for that account requires setting a new password before proceeding to any other screen.
- **Admin ↔ Employee link**: profile row has a nullable `employee_id` foreign key to the Employee table. No cascading behavior beyond standard FK constraints; deleting an Employee record that's linked from a profile should be blocked or nulled out (implementation detail for ticket-level resolution — flag as a decision needed during `/to-tickets`).
- **Admin management exclusivity**: create/update/delete of Admin profiles and their permission-matrix rows are gated on `role = owner` in code and in RLS policy, never on a permission-matrix entry (see ADR-0003). This is enforced at the database (RLS) layer, not only in application code.
- **Permission matrix**: a table keyed by (admin profile id, resource, action) → boolean grant. Resources: `employees`, `website_content`, `company_settings`. Actions: `create`, `read`, `update`, `delete`. Owners are never rows in this table — their access check always short-circuits to "allowed" based on `role = owner`.
- **Permission enforcement point**: every service-layer function that mutates or reads Employees, Website Content, or Company Settings checks the permission matrix first, and RLS policies on the underlying tables enforce the same rule as a second layer (defense in depth) — the service layer is not the only gate.
- **Website Content model**: a fixed, pre-defined set of pages (exact list deferred — open item, see Out of Scope). Each page has one or more content blocks (text or image) that Admins with `website_content` `update` permission can edit. No dynamic page creation/deletion by Admins.
- **Company Settings model**: a single-row (or singleton-per-tenant, consistent with the single-tenant ADR-0002) settings record: branding (logo, company name) and theme configuration.
- **Theme**: dark/light toggle scoped to the admin panel UI only; persisted per-account (server-stored preference or client-persisted, implementation detail for ticket-level resolution). Public website ignores this setting entirely and always renders light.
- **External App integration**: explicitly out of scope for this spec (see Out of Scope) — schema should not preclude adding it later, but no API surface or service-role credentialing for it is built now.
- **i18n**: single language (Thai) only; no i18n infrastructure, no per-locale fields.
- **Deployment shape**: single-tenant (ADR-0002) — no tenant/company scoping column anywhere in the schema.

## Testing Decisions

- Primary seam: a domain service layer of plain async functions per resource (`lib/permissions.ts`, `lib/auth.ts`, `lib/employees.ts`, `lib/admins.ts`, `lib/website-content.ts`, `lib/company-settings.ts`). All business rules — permission checks, username→email resolution, CRUD — live here; UI (Server Components/Actions) contains no business logic and only calls into this layer.
- Tests call these service functions directly. No mocking of the Supabase client or query builder.
- Integration tests run against a real local Supabase instance (`supabase start` via the Supabase CLI), so RLS policies are exercised for real, not assumed.
- `lib/permissions.ts`'s core grant-check logic should also have narrow, fast unit tests for its pure decision logic (given a matrix state and a requested resource/action, does it allow or deny) separate from the database-backed integration tests, since that logic has no I/O.
- Good tests here assert observable behavior of the service functions (e.g., "an Admin without `employees:update` permission gets a denial calling `updateEmployee`, and the row is unchanged in the database") — not internal implementation details like which SQL was issued.
- No prior art exists in this repo (fresh `create-next-app` scaffold, no test runner installed yet) — first ticket in the eventual task graph must establish the test runner (a Vitest setup pointed at a local Supabase instance is the natural fit for this stack, but the exact runner choice can be finalized at `/to-tickets` time).
- UI/rendering tests (browser-level, visual) are out of scope for this spec.

## Out of Scope

- The External App itself, and any API/auth mechanism for it to consume this system's data (ADR territory deferred; only non-precluding schema is in scope now).
- Self-service, email-based password reset for Admins (phase 1 is Owner-driven only, per ADR-0001's consequences).
- Multi-tenant/SaaS support (ADR-0002).
- Multi-language / i18n infrastructure.
- Dynamic page creation for Website Content (only a fixed, pre-defined set of pages, edited via content blocks).
- Dark mode for the public website (admin panel only).
- The exact initial list of Website Content pages — floated candidates were Home, About Us, Contact, Careers, but this was explicitly deferred during grilling and should be settled at `/to-tickets` time.
- Fine-grained per-page permissions for Website Content (the resource is granted as a whole, not per individual page).

## Further Notes

- Domain vocabulary for this spec is defined in `CONTEXT.md` at the repo root (Owner, Admin, Employee, External App, Permission Matrix, Auth Login, Contact Email, Website Content, Company Settings) — tickets and code should use these terms, not synonyms.
- Relevant ADRs: `docs/adr/0001-supabase-auth-with-synthetic-email.md`, `docs/adr/0002-single-tenant-deployment.md`, `docs/adr/0003-admin-management-owner-exclusive.md`.
- This is a large, multi-domain spec (auth, permissions, employee CRUD, CMS-lite, settings, theming). Expect `/to-tickets` to produce a sizeable task graph; the auth + permission-matrix foundation should block nearly everything else, since every other resource's CRUD depends on the permission-check function existing first.
