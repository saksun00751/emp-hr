# 11: Owner/Admin optional link to an Employee record

**What to build:** an Owner or Admin whose profile has `employee_id` set (ticket 04 allows setting this) can see their own linked Employee record's HR details (name, position) from their own profile view. Accounts with no link work normally with no such section shown.

**Blocked by:** 04 (Owner manages Admin accounts), 07 (Employee CRUD)

**Status:** done

- [x] An Owner/Admin profile view shows the linked Employee's name and position when `employee_id` is set
- [x] An Owner/Admin profile view shows no Employee section (not an error or empty box) when `employee_id` is unset
- [x] Deleting an Employee record that is linked from a profile does not crash the app; the profile's `employee_id` is cleared or the deletion is blocked (pick one behavior and apply it consistently — document the choice in the PR)
- [x] Integration test: linking, viewing, and unlinking an Employee from a profile all behave as specified

## Comments

This ticket is purely additive display work on top of what tickets 04/07 already built: `setAdminEmployeeLink` (linking/unlinking) and the `profiles.employee_id -> employees.id on delete set null` FK already exist and needed no changes.

**Access-pattern choice: option (b), a narrower self-read path, not `getEmployee`/`employees:read`.** Went with a new `getOwnLinkedEmployee(supabase, profile)` in `lib/employees.ts` plus an additive RLS policy (`employees_select_own_linked`, migration `20260915071000_employee_self_link_read.sql`: `using (id = (select employee_id from profiles where id = auth.uid()))`) rather than reusing `getEmployee` gated by `employees:read`. Reasoning: the ticket's own framing is explicit — user story 9-10 says "I want to see our own HR data... connected to our system login," which is about an account seeing *itself* reflected back, not about browsing the Employees resource. Requiring a separate `employees:read` grant just to see your own name/position would mean an Admin with zero Employees access (a very plausible real Admin — e.g. one who only edits Website Content) couldn't see their own linked info despite it being no more sensitive than "who am I," something already implicit in their authenticated session. Since Postgres RLS policies for the same command (`select`) are permissive and OR together, this new policy is strictly additive: it does not weaken `employees_select` (still requires the `employees:read` grant for the general list/detail views) — it just adds one more legitimate way to see a row, scoped tightly to `id = your own profiles.employee_id`, which by construction can never be another Admin's row. `getOwnLinkedEmployee` mirrors this at the service layer: it takes `profile.employee_id` (never caller-supplied input) and short-circuits to `null` without a query when unset, so an unlinked account never hits the database for this and the profile view renders nothing extra.

**FK-cascade behavior**: confirmed (not just assumed) that ticket 07's `on delete set null` FK is what satisfies the third acceptance criterion — `tests/integration/employee-self-link.test.ts`'s fourth test deletes a linked Employee via the service-role client, then reads the profile row back and asserts `employee_id` is `null`, and additionally signs in as that now-unlinked Admin and calls `getOwnLinkedEmployee` end-to-end to confirm it returns `null` without throwing, rather than trusting the migration comment alone.

**UI**: `app/admin/page.tsx` (the account's own profile view) now calls `getOwnLinkedEmployee(supabase, profile)` alongside its existing `getOwnGrants` call and renders a small "Linked employee record" panel with name + position only when non-null; nothing is rendered (not an empty box) when `employee_id` is unset.

**Tests**: `tests/integration/employee-self-link.test.ts`, 4 new cases against the real local Supabase instance (no mocking): (1) a linked Admin with *zero* `permission_grants` rows sees their own Employee's name/position, both via the service function and via a raw direct query on their own client (proving the RLS policy itself, not just the service layer, grants this); (2) an unlinked Admin gets `null`; (3) unlinking via `setAdminEmployeeLink(..., null)` hides it again; (4) the FK-cascade case above.

Verified locally: `npm run supabase:start`, `npx supabase db reset` (new migration applies cleanly on top of tickets 01–10's), `npm test` → 71/71 passing (67 prior + 4 new), `npm run lint` clean, `npm run build` succeeds (route list unchanged — `/admin` is still the only route touched).

Deviations: none. One environment note unrelated to the change itself: this worktree's `node_modules` and `.env.local` weren't present at task start (only the main checkout's were) — ran `npm install` and populated `.env.local` from `supabase status` output locally so `npm run build`/`npm test` could actually execute; this is worktree bootstrapping, not a code change.
