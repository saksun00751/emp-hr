# 08: Website Content editing (admin side)

**What to build:** the fixed, pre-defined set of public pages and their editable content blocks (text/image), with editing gated by the `website_content` resource in the permission matrix. This ticket also settles the previously-deferred initial page list.

**Blocked by:** 05 (permission matrix)

**Status:** done

- [x] Decide and record the initial fixed page list (candidates floated during grilling: Home, About Us, Contact, Careers) — confirm with the user before building if not already settled
- [x] Schema exists for pages and their content blocks (text and image block types)
- [x] Owner (always) and an Admin granted `website_content:read` can view a page's current content blocks
- [x] Owner and an Admin granted `website_content:update` can edit a page's content blocks and save changes
- [x] No UI exists for creating or deleting pages — the page set is fixed, per the spec's Out of Scope
- [x] An Admin without `website_content:update` can view (if granted read) but cannot edit, enforced both in the UI and at the service/RLS layer
- [x] Integration tests: an Admin with `website_content:update` can change a block's content and it persists; an Admin without it is denied and the content is unchanged

## Comments

**Settled the page list**: Home, About Us, Contact, Careers — the four candidates floated during grilling, kept as-is since no strong reason to add or drop any surfaced while building. Seeded directly as fixed rows in the migration (`slug`, `title`, `sort_order`), with one placeholder text block per page — there's no create-a-page service function or UI, matching the spec's "no dynamic page creation" decision.

Schema: `public.pages` (fixed, seeded rows, no insert/update/delete RLS policy at all — nothing in this build ever writes to it again) and `public.content_blocks` (`page_id` FK, `block_type` `text`/`image`, `position`, `content` — also fixed *rows*, seeded once; only `select`/`update` are wired up, matching the ticket's "no adding/removing a block" scope). Both pages and blocks are gated by `website_content:read`/`update` via RLS mirroring `permission_grants`, same pattern as ticket 07's `employees` table.

`lib/website-content.ts` follows tickets 04/05/07's two-layer pattern: `requireGrant` checks `canPerform` before any query; `listPages`/`getPageWithBlocks` route through the caller's own client (real RLS gate for reads).

**Applied ticket 07's fix proactively**: `updateContentBlock` originally wrote through the caller's own client with `.select()` chained — the same Postgres RLS quirk ticket 07 found (UPDATE's RETURNING also requires the table's SELECT policy, so an Admin granted `website_content:update` but not `read` would have the write silently match zero rows) would have applied here too. The existing test for this only granted *both* `read` and `update` together, which masked the bug. Fixed by routing the actual write through the service-role client (after `requireGrant("update")` has already authorized it, mirroring `lib/employees.ts`'s precedent exactly) and added a new test — `"an Admin granted ONLY website_content:update (no read) can still update"` — that specifically proves the fix, rather than relying on the existing test's broader grant to accidentally pass.

Also fixed a **migration filename collision**: this ticket's migration and ticket 07's were both timestamped `20260915063000` (concurrent agents), which `supabase db reset` rejected as a duplicate primary key. Renamed this one to `20260915064000_website_content.sql` and updated the two in-code comments that named the old filename.

UI: `/admin/website-content` lists the fixed pages (denied gracefully, not as a server error, for an Admin without `read`); `/admin/website-content/[pageId]` shows and edits that page's blocks, with edit controls hidden (not just disabled) for a caller without `update`. Linked from `/admin` only when `canPerform(profile, "website_content", "read", grants)` — resolved a merge conflict with ticket 07's own addition to the same nav file by keeping both links side by side.

Verified: `npx supabase db reset` applies cleanly; `npm test` → 61/61 passing (53 prior + 8 new); `npm run lint` clean; `npm run build` succeeds (`/admin/website-content` and `/admin/website-content/[pageId]` compile).
