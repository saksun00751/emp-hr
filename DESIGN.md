# DESIGN.md — Emp-HR Back Office

## 1. Visual Theme & Atmosphere

A back-office admin tool, not a marketing site: it should read as calm, dense-information-friendly, and trustworthy — closer to a settings panel or an internal ops dashboard than a consumer app. Owners and Admins live in this UI for CRUD work (Employees, Website Content, Company Settings, Permissions), so legibility and low visual noise matter more than personality. The public-facing website (Home/About Us/Contact/Careers) is a separate, lighter surface — see §7.

## 2. Color Palette

Tailwind v4, class-based dark mode (`.dark` on `<html>`, manual per-account toggle — see `app/globals.css` and ticket 06). Neutral scale is **zinc**, not gray or slate — keep new components on zinc so borders/text tones stay consistent with what's already built.

| Role | Light | Dark |
|---|---|---|
| Page background | `bg-zinc-50` | `dark:bg-black` |
| Card / panel background | `bg-white` (implicit, via `--background`) | `dark:bg-zinc-900` |
| Primary text | `text-zinc-900` / default foreground | `dark:text-zinc-50` |
| Secondary text (labels, meta, helper copy) | `text-zinc-600` | `dark:text-zinc-400` |
| Tertiary text (timestamps, ids) | `text-zinc-500` | `dark:text-zinc-500` |
| Borders | `border-black/[.15]` | `dark:border-white/[.2]` |
| Border hover / focus | `border-black/[.08]` (subtle dividers) | `dark:border-white/[.1]` |
| Primary action (buttons) | `bg-foreground text-background`, hover `hover:bg-[#383838]` | `dark:hover:bg-[#ccc]` |
| Secondary action (outline buttons) | `border-black/[.15]`, hover `hover:bg-black/[.04]` | `dark:border-white/[.2]`, hover `dark:hover:bg-[#1a1a1a]` |
| Destructive text/border | `text-red-600` / `border-red-600/[.4]` | `dark:text-red-400` / `dark:border-red-400/[.4]` |
| Success / confirmation text | `text-green-700` | `dark:text-green-400` |
| Warning (e.g. temp-password notices) | `text-amber-800 bg-amber-100` | `dark:text-amber-300 dark:bg-amber-900` |

Root CSS variables (`app/globals.css`): `--background`/`--foreground` (`#ffffff`/`#171717` light, `#0a0a0a`/`#ededed` dark). Don't hardcode hex in components — use the Tailwind utilities above, which already key off these tokens via the `dark:` variant.

## 3. Component Stylings

- **Cards / panels:** `rounded` (default, ~6px) or `rounded-lg` for larger containers, `border border-black/[.15] dark:border-white/[.2]`, padding `p-4` for compact rows, `px-6 py-10` for page-level containers.
- **Buttons:**
  - Primary: `rounded-full bg-foreground text-background px-4 py-1.5 text-sm`, disabled state `disabled:opacity-60`.
  - Secondary/outline: `rounded-full border border-black/[.15] dark:border-white/[.2] px-4 py-1.5 text-sm`, hover background per §2.
  - Destructive: same shape as secondary, but red text/border per §2 — never fill destructive buttons solid red; this is an internal tool, not a place for alarm-red blocks.
- **Forms:** stacked `flex flex-col gap-3`, label `text-sm font-medium` above each `rounded border border-black/[.15] dark:border-white/[.2] px-3 py-2 dark:bg-transparent` input. Inline error under the field/form: `role="alert" text-sm text-red-600 dark:text-red-400`. Inline success/notice: `text-sm text-green-700 dark:text-green-400`.
- **Lists/rows** (Employees, Admins, permission grants): `<ul className="flex flex-col gap-4">` of bordered row cards, not dense `<table>` grids — matches the existing Admin/Employee/Settings pages. A true tabular layout (e.g. the Permission Matrix) is the one deliberate exception — grids read better than repeated cards there.
- **Navigation:** flat pill links (`rounded-full border`, same shape as secondary buttons) in a `flex flex-wrap gap-2` row under the page header, grouped by who can see them (Owner-only group separate from the general group) — see `app/admin/page.tsx`.

## 4. Typography

- **Font:** Geist Sans (`--font-geist-sans`) for UI text, Geist Mono (`--font-geist-mono`) available for anything tabular/numeric (ids, counts) if a future screen needs it — not used yet, don't introduce a third typeface.
- **Page titles:** `text-2xl font-semibold`.
- **Section/card titles:** `text-lg font-medium`.
- **Body:** default size (`text-base`, ~16px), `text-sm` for form labels, helper copy, and button text.
- **Meta/tertiary:** `text-xs` sparingly (timestamps, secondary identifiers only).

## 5. Layout Principles

- **No sidebar.** Flat top-to-bottom page: header row (title + primary action), then content. This matches every admin screen built so far (`/admin`, `/admin/employees`, `/admin/admins`, `/admin/permissions`, `/admin/settings`, `/admin/website-content`) — don't introduce a sidebar nav for a new screen without discussing it first, since it'd be inconsistent with the rest of the panel.
- **Single column, generous max-width implied by page padding** (`px-6 py-10`), not a fixed content width — the app doesn't constrain to a centered column today.
- **Spacing:** multiples of Tailwind's default scale, mostly `gap-2`/`gap-3` (related controls), `gap-4` (list items), `gap-6` (page sections).
- **Permission Matrix is the one grid layout** — rows are Admins, columns are resource×action, per ticket 05. Everything else is single-column stacked content.

## 6. Do's and Don'ts

- ✅ **Do** keep every new interactive control's disabled/pending state visually obvious (`disabled:opacity-60` is the established pattern) — Server Actions have latency, don't ship a control that looks clickable while a request is in flight.
- ✅ **Do** pair every destructive action (delete Admin, delete Employee, deactivate) with a same-shape-as-secondary button, text/border-colored red, never a filled red button — consistent with the existing Admin/Employee row actions.
- ✅ **Do** show a genuinely read-only view (no save button, no disabled-ghost controls) when the signed-in Admin lacks the relevant permission grant — don't render a form they can't submit.
- ❌ **Don't** introduce a second neutral color scale (gray, slate, neutral) alongside zinc — pick zinc, always.
- ❌ **Don't** hardcode hex colors in a component; use the Tailwind utility classes in §2, which already respect the dark-mode variant.
- ❌ **Don't** build a densely-nested sidebar/breadcrumb navigation system — the flat pill-nav-under-header pattern is the one this app uses everywhere.

## 7. Public Website (separate surface)

The public pages (`/`, `/about-us`, `/contact`, `/careers`) are **light-mode only, always** (ticket 09 — enforced via `proxy.ts` regardless of visitor OS preference or any admin's stored theme). They are content pages, not the admin tool:

- Background stays `bg-white`; don't apply the admin panel's `zinc`/dark surface treatment here.
- Reuse the same typography scale (§4) and button shapes (§3) for visual continuity between the two surfaces, but keep layout content-first (heading, body copy, image/text blocks from Website Content) rather than the admin's dense list/form patterns.
- No admin chrome (no theme toggle, no nav pills to `/admin/*`) ever renders on these routes.
