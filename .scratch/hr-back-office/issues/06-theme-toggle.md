# 06: Dark/Light theme toggle in the admin panel

**What to build:** an Owner or Admin can switch the admin panel between light and dark mode, and the choice persists across sessions. This is a personal preference, not gated by the permission matrix. The public website is unaffected and always renders light (enforced in ticket 09).

**Blocked by:** 02 (Owner/Admin login)

**Status:** ready-for-agent

- [ ] A visible control in the admin panel toggles between light and dark mode
- [ ] The admin panel's appearance actually changes (colors/contrast) when toggled, for all admin panel screens built so far
- [ ] The choice persists across a logout/login cycle for the same account
- [ ] A different account's theme preference is independent (Account A's dark mode doesn't affect Account B's session)
