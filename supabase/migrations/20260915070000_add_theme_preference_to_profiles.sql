-- Ticket 06: dark/light theme toggle in the admin panel.
--
-- Personal preference, per CONTEXT.md's Theming decision ("dark mode
-- applies to the admin panel only") and spec user story 31 ("I want my
-- theme preference to persist across sessions"). Stored as a new nullable
-- column on `profiles` rather than client-side storage (cookie/
-- localStorage) because the ticket's acceptance criterion is "persists
-- across a logout/login cycle for the *same account*" -- read literally,
-- that's an account-scoped guarantee, not a device-scoped one. A cookie
-- or localStorage value would satisfy "persists across sessions on this
-- browser" but would not follow the same account to a different device or
-- browser, and worse, would leak Account A's chosen theme to whichever
-- Account B next signs in on the same browser (device storage isn't
-- scoped per-account the way a `profiles` row is). Storing it on the
-- `profiles` row sidesteps both problems for free, at the cost of one
-- extra column on an already-existing single-row-by-`auth.uid()` lookup.
--
-- `null` means "no preference set yet" -- distinct from an explicit
-- `'light'` -- so a freshly created or never-toggled account defers to the
-- browser's OS-level `prefers-color-scheme` (handled client-side, see
-- app/layout.tsx's inline script) instead of being silently forced into
-- one theme the first time they open the admin panel.
alter table public.profiles
  add column if not exists theme_preference text
    check (theme_preference in ('light', 'dark'));

comment on column public.profiles.theme_preference is
  'Personal dark/light mode preference for the admin panel UI (ticket 06). NULL = no preference set yet, defer to OS-level prefers-color-scheme.';

-- No RLS policy change for reads: `profiles_select_own` (ticket 02
-- migration) already lets a signed-in Owner/Admin read every column of
-- their own row, this one included.
--
-- Deliberately no new self-service RLS update policy either. `profiles`
-- has no insert/update/delete policy for `authenticated` at all (ADR-0003:
-- writes are service-role only) -- this migration doesn't poke a new hole
-- in that for one column. Instead `lib/theme.ts#setThemePreference` routes
-- its write through the service-role client, scoped to exactly the
-- caller's own already-authenticated `auth.uid()` (never client-supplied),
-- the same pattern `lib/auth.ts#changePassword` already uses to clear
-- `must_change_password` on the caller's own row.
