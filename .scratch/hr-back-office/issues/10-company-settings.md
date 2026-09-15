# 10: Company Settings (branding + theme config)

**What to build:** the single-row, site-wide Company Settings resource — branding (logo, company name) and theme configuration used by the public website's identity — gated by the `company_settings` resource in the permission matrix, distinct from `website_content`.

**Blocked by:** 05 (permission matrix)

**Status:** done

- [x] Schema exists for a singleton Company Settings record (logo, company name, theme configuration), consistent with the single-tenant deployment (no per-tenant scoping needed)
- [x] Owner (always) and an Admin granted `company_settings:read` can view current settings
- [x] Owner and an Admin granted `company_settings:update` can edit and save settings
- [x] An Admin granted `website_content` permissions but not `company_settings` permissions cannot view or edit Company Settings, demonstrating the two resources are independently gated
- [x] Integration tests: an Admin with `company_settings:update` can change branding and it persists; an Admin without it is denied and settings are unchanged

## Comments

Singleton enforced at the schema level: `id smallint primary key default 1 check (id = 1)` — a second row is a constraint violation, not something the app has to remember to prevent. The row is seeded once by the migration; `lib/company-settings.ts` never inserts, only selects/updates `id = 1`. Theme config kept small (two color columns) rather than a jsonb blob, per the ticket's "doesn't need to be elaborate" note. RLS mirrors ticket 07/08's `permission_grants` pattern exactly, with `company_settings` as its own distinct resource in the check — proven independent from `website_content` by the resource-independence test.

`lib/company-settings.ts` follows the established two-layer pattern (`requirePermission` checks `canPerform` first; reads route through the caller's own client for a real RLS gate) and defines its own `PermissionDeniedError`. **Correction made post-merge**: this comment originally claimed tickets 07/08 import and reuse this same class — false. Tickets 07 (`lib/employees.ts`), 08 (`lib/website-content.ts`), and this ticket were built concurrently and each independently defined a same-named, differently-shaped `PermissionDeniedError` class in their own module. Functionally harmless (each page only imports its own resource's error type), but flagged here as a simplification candidate for a later cleanup pass rather than retrofitted now.

**Applied ticket 07's fix proactively** (same as ticket 08): `updateCompanySettings` originally wrote through the caller's own client with `.select()` chained. Since `company_settings:update` is deliberately a separate grant from `read` (the module's own docstring already called this out as legitimate — an Admin with only `read` gets a genuinely read-only UI), the Postgres RLS quirk ticket 07 found (UPDATE's RETURNING requires the table's SELECT policy too) would have silently broken update-only Admins. The existing update-success test granted both `read` and `update` together, masking it. Fixed by routing the write through the service-role client after `requirePermission("update")` authorizes it, and added a dedicated test — `"an Admin granted ONLY company_settings:update (no read) can still update"` — proving the fix rather than relying on the broader-grant test to accidentally pass.

Also resolved a **migration timestamp collision**: this ticket, ticket 07, and ticket 08 were all built concurrently and picked overlapping `20260915063000` timestamps. Renamed this one to `20260915065000_company_settings.sql` (after 07's `063000` and 08's `064000`) and updated the one in-code comment naming the old filename.

UI: `/admin/settings`, linked from `/admin` only when `canPerform(profile, "company_settings", "read", grants)` — matching ticket 08's pattern for its own nav link (the WIP version had it unconditional; added the gate while resolving the merge conflict with tickets 07/08's own additions to the same nav file, all three links now sit side by side). Read-only Admins see values with no save form; Admins with `update` get the editable form.

Verified: `npx supabase db reset` applies cleanly (all four resource migrations — employees, website_content, company_settings, theme_preference — now load in a consistent, collision-free order); `npm test` → 67/67 passing (61 prior + 6 new); `npm run lint` clean; `npm run build` succeeds (`/admin/settings` compiles).
