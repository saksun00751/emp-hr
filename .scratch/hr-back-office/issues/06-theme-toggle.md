# 06: Dark/Light theme toggle in the admin panel

**What to build:** an Owner or Admin can switch the admin panel between light and dark mode, and the choice persists across sessions. This is a personal preference, not gated by the permission matrix. The public website is unaffected and always renders light (enforced in ticket 09).

**Blocked by:** 02 (Owner/Admin login)

**Status:** done

- [x] A visible control in the admin panel toggles between light and dark mode
- [x] The admin panel's appearance actually changes (colors/contrast) when toggled, for all admin panel screens built so far
- [x] The choice persists across a logout/login cycle for the same account
- [x] A different account's theme preference is independent (Account A's dark mode doesn't affect Account B's session)

## Comments

New migration `20260915070000_add_theme_preference_to_profiles.sql` adds `profiles.theme_preference` (`'light' | 'dark' | null`), chosen over cookie/localStorage because the acceptance criterion is account-scoped persistence ("across a logout/login cycle for the same account"), not device-scoped — a device-local value would also leak Account A's theme to whichever Account B next signs in on the same browser. `null` means "no preference set," which defers to the OS's `prefers-color-scheme` rather than forcing a theme on first visit. No new RLS write policy: `lib/theme.ts#setThemePreference` follows `lib/auth.ts#changePassword`'s established pattern — writes through the service-role client, scoped to the caller's own already-authenticated `auth.uid()`.

Tailwind v4's dark mode is switched from the default OS-only strategy to a manual class-based one (`@custom-variant dark (&:where(.dark, .dark *));` in `app/globals.css`, Tailwind v4's documented approach), so a `.dark` class on `<html>` — not just OS preference — controls the theme.

`app/layout.tsx` (now async) resolves the signed-in account's `theme_preference` server-side and puts the `dark` class on `<html>` before first paint (no flash of wrong theme). When there's no stored preference (no session, e.g. `/login`, or an account that's never toggled), a small `beforeInteractive` inline script decides the class client-side from `prefers-color-scheme`, preserving the scaffold's original OS-driven fallback.

`components/theme-toggle.tsx` is rendered once in `app/admin/layout.tsx`'s shared header, so it appears on every route under `/admin` automatically. It optimistically flips the `<html>` class on click, then persists via `setThemeAction` (`app/admin/actions.ts`, a thin Server Action wrapper with no business logic, calling `revalidatePath("/", "layout")` so the change takes effect without a hard refresh). Not shown on `/login` (no session to persist against) or `/change-password` (single-purpose gate) — both still render in whatever theme is already in effect, they just don't offer the control to change it.

**Fixes made after the implementing agent hit a rate limit mid-verification** (work otherwise complete and unmodified): (1) `components/theme-toggle.tsx`'s mount-sync `useEffect` tripped the `react-hooks/set-state-in-effect` lint rule — added a documented `eslint-disable-next-line`, since this is the standard escape hatch for syncing with an external, pre-React DOM mutation (the inline script), not the cascading-render anti-pattern the rule targets. (2) `tests/unit/permissions.test.ts`'s `makeProfile` fixture (from ticket 05, predates this ticket's `Profile.theme_preference` field) was missing the new field, which `tsc` correctly flagged as a build error — added `theme_preference: null` to the fixture.

Verified: `npx supabase db reset` applies cleanly; `npm test` → 41/41 passing (35 prior + a new `tests/integration/theme.test.ts`); `npm run lint` clean; `npm run build` succeeds (all `/admin/*` routes still compile; root `/` is now server-rendered per-request instead of static, since the root layout does an auth check — a scope note for whichever ticket builds the public site in 09, not a problem for this ticket).
