# 08: Website Content editing (admin side)

**What to build:** the fixed, pre-defined set of public pages and their editable content blocks (text/image), with editing gated by the `website_content` resource in the permission matrix. This ticket also settles the previously-deferred initial page list.

**Blocked by:** 05 (permission matrix)

**Status:** ready-for-agent

- [ ] Decide and record the initial fixed page list (candidates floated during grilling: Home, About Us, Contact, Careers) — confirm with the user before building if not already settled
- [ ] Schema exists for pages and their content blocks (text and image block types)
- [ ] Owner (always) and an Admin granted `website_content:read` can view a page's current content blocks
- [ ] Owner and an Admin granted `website_content:update` can edit a page's content blocks and save changes
- [ ] No UI exists for creating or deleting pages — the page set is fixed, per the spec's Out of Scope
- [ ] An Admin without `website_content:update` can view (if granted read) but cannot edit, enforced both in the UI and at the service/RLS layer
- [ ] Integration tests: an Admin with `website_content:update` can change a block's content and it persists; an Admin without it is denied and the content is unchanged
