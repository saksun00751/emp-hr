# 09: Public website rendering

**What to build:** the public-facing side of Website Content — an unauthenticated visitor sees the current saved content of each fixed page, always in light mode regardless of the admin panel's theme setting.

**Blocked by:** 08 (Website Content editing)

**Status:** ready-for-agent

- [ ] Each fixed page (per the list settled in ticket 08) has a public route rendering its current content blocks
- [ ] No authentication is required to view these public pages
- [ ] The public pages always render in light mode; the admin panel's dark/light setting (ticket 06) has no effect on them
- [ ] Editing a page's content in the admin panel (ticket 08) and reloading the public page shows the updated content
- [ ] A page with no content blocks yet renders without error (empty state, not a crash)
