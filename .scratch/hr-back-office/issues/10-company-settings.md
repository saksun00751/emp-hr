# 10: Company Settings (branding + theme config)

**What to build:** the single-row, site-wide Company Settings resource — branding (logo, company name) and theme configuration used by the public website's identity — gated by the `company_settings` resource in the permission matrix, distinct from `website_content`.

**Blocked by:** 05 (permission matrix)

**Status:** ready-for-agent

- [ ] Schema exists for a singleton Company Settings record (logo, company name, theme configuration), consistent with the single-tenant deployment (no per-tenant scoping needed)
- [ ] Owner (always) and an Admin granted `company_settings:read` can view current settings
- [ ] Owner and an Admin granted `company_settings:update` can edit and save settings
- [ ] An Admin granted `website_content` permissions but not `company_settings` permissions cannot view or edit Company Settings, demonstrating the two resources are independently gated
- [ ] Integration tests: an Admin with `company_settings:update` can change branding and it persists; an Admin without it is denied and settings are unchanged
