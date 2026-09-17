# DESIGN.md — Emp-HR Back Office

## 1. Visual Theme & Atmosphere

A proper HR back office — a persistent-sidebar operations workspace, not a marketing site, and not a bare CRUD panel either. Owners and Admins live in this UI for CRUD work (Employees, Company Settings, Permissions) plus at-a-glance overview (dashboard stat tiles), so it should read like a dedicated HR product: a fixed nav rail for orientation, a header for identity/search, and card-based content that establishes hierarchy at a glance. The public-facing website (Home/About Us/Contact/Careers) is a separate, lighter surface — see §7.

## 2. Color Palette

Tailwind v4, class-based dark mode (`.dark` on `<html>`, manual per-account toggle — see `app/globals.css` and ticket 06). Neutral scale is **slate**, with **violet** as the sidebar/brand accent and **blue** as the content-area accent (stat icons, section eyebrows, links) — don't mix in zinc/gray/neutral.

| Role | Light | Dark |
|---|---|---|
| App shell background | `bg-[#f5f4fa]` | `dark:bg-[#0f1117]` |
| Sidebar background | `bg-[#fbfaff]` | `dark:bg-[#171522]` |
| Card / panel background | `bg-white` | `dark:bg-slate-900` |
| Primary text | `text-slate-900` | `dark:text-slate-100` / `dark:text-white` |
| Secondary text (labels, meta, helper copy) | `text-slate-500` / `text-slate-600` | `dark:text-slate-400` |
| Tertiary text (timestamps, ids) | `text-slate-400` | `dark:text-slate-500` |
| Borders | `border-slate-200` | `dark:border-slate-800` |
| Sidebar active nav item | `bg-violet-100 text-violet-700 font-semibold` | `dark:bg-violet-950/50 dark:text-violet-300` |
| Section eyebrow / accent | `text-blue-600` | `dark:text-blue-400` |
| Primary action (buttons) | `bg-foreground text-background`, hover `hover:bg-[#383838]` | `dark:hover:bg-[#ccc]` |
| Secondary action (outline buttons) | `border-slate-200`, hover `hover:bg-slate-50` | `dark:border-slate-700`, hover `dark:hover:bg-slate-800` |
| Destructive text/border | `text-red-600` / `border-red-600/[.4]` | `dark:text-red-400` / `dark:border-red-400/[.4]` |
| Success / confirmation text | `text-green-700` | `dark:text-green-400` |
| Warning (e.g. temp-password notices) | `text-amber-800 bg-amber-100` | `dark:text-amber-300 dark:bg-amber-900` |

Root CSS variables (`app/globals.css`): `--background`/`--foreground` (`#ffffff`/`#171717` light, `#0a0a0a`/`#ededed` dark). Don't hardcode hex outside the shell/sidebar tones above — everything else uses the Tailwind utilities in this table, which already key off `dark:`.

## 3. Component Stylings

Built on shadcn/ui primitives (`components/ui/` — `Card`, `Badge`, `Button`, `Input`, `Label`, `Table`, `Separator`) plus `lucide-react` icons. Prefer these over ad-hoc markup for new screens.

- **Cards / panels:** `rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm`, padding `p-5` for stat/content cards. Dashboard stat tiles add `hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md` since they're links.
- **Buttons:**
  - Primary: `rounded-full bg-foreground text-background px-4 py-1.5 text-sm`, disabled state `disabled:opacity-60`.
  - Secondary/outline: `rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium`, hover per §2.
  - Destructive: same shape as secondary, but red text/border per §2 — never fill destructive buttons solid red; this is an internal tool, not a place for alarm-red blocks.
- **Forms:** stacked `flex flex-col gap-3`, label `text-sm font-medium` above each `rounded border border-slate-200 dark:border-slate-700 px-3 py-2 dark:bg-transparent` input. Inline error under the field/form: `role="alert" text-sm text-red-600 dark:text-red-400`. Inline success/notice: `text-sm text-green-700 dark:text-green-400`.
- **Lists/rows** (Employees, Admins, permission grants): a bordered `rounded-2xl` container with a `md:grid` column-header row, then a `divide-y` list of rows — table-like structure without a dense `<table>` grid (see `app/admin/employees/page.tsx`). The Permission Matrix stays a true `<table>` (§ Table component) — rows are Admins, columns are resource×action.
- **Navigation:** persistent left sidebar (`AdminSidebarNav`, `app/admin/layout.tsx`) — icon + label + optional description per link, active state per §2, permission-gated link list computed server-side in the layout. Collapses to a horizontal scroll strip below `lg`. This replaced the old flat pill-nav-under-header pattern — don't reintroduce that.

## 4. Typography

- **Font:** Geist Sans (`--font-geist-sans`) for UI text, Geist Mono (`--font-geist-mono`) available for anything tabular/numeric (ids, counts) if a future screen needs it — not used yet, don't introduce a third typeface.
- **Page titles:** `text-3xl font-semibold tracking-tight`.
- **Section eyebrows:** `text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400` above a page/section title.
- **Section/card titles:** `text-base font-semibold` (dashboard sections), `text-lg font-medium` (page-level cards).
- **Body:** default size (`text-base`, ~16px), `text-sm` for form labels, helper copy, and button text.
- **Meta/tertiary:** `text-xs` sparingly (timestamps, secondary identifiers only).

## 5. Layout Principles

- **Persistent sidebar shell.** `app/admin/layout.tsx` renders a fixed-width (`lg:w-[248px]`) left sidebar (brand mark, nav links, account/theme/logout footer) plus a right column with a slim identity/search header above `{children}`. This is the standard for every `/admin/*` route (`/admin`, `/admin/employees`, `/admin/admins`, `/admin/permissions`, `/admin/settings`) — a new screen inherits it automatically via the layout, don't build a competing header.
- **Dashboard uses a stat-tile + quick-access-card pattern** (`app/admin/page.tsx`): a `grid sm:grid-cols-2 xl:grid-cols-3` of linked stat tiles above a single `Card` of quick-access rows. Stat tiles only render when the signed-in account can actually read that resource (see §6).
- **Content pages stay single-column** within the sidebar shell, padding `px-5 py-7 lg:px-8 lg:py-9` (or `lg:px-10 lg:py-9` for the dashboard).
- **Spacing:** multiples of Tailwind's default scale, mostly `gap-2`/`gap-3` (related controls), `gap-4` (list items), `gap-6`–`gap-8` (page sections).
- **Permission Matrix is the one dense grid layout** — rows are Admins, columns are resource×action, per ticket 05. Everything else is single-column stacked content or the row-list pattern in §3.

## 6. Do's and Don'ts

- ✅ **Do** keep every new interactive control's disabled/pending state visually obvious (`disabled:opacity-60` is the established pattern) — Server Actions have latency, don't ship a control that looks clickable while a request is in flight.
- ✅ **Do** pair every destructive action (delete Admin, delete Employee, deactivate) with a same-shape-as-secondary button, text/border-colored red, never a filled red button — consistent with the existing Admin/Employee row actions.
- ✅ **Do** show a genuinely read-only view (no save button, no disabled-ghost controls) when the signed-in Admin lacks the relevant permission grant — don't render a form they can't submit. The dashboard extends this to stat tiles: a tile for a resource the account can't read is dropped, not shown with a placeholder.
- ❌ **Don't** introduce a second neutral color scale (gray, zinc, neutral) alongside slate — pick slate, always.
- ❌ **Don't** hardcode hex colors in a component outside the shell tones in §2; use the Tailwind utility classes, which already respect the dark-mode variant.
- ❌ **Don't** reintroduce the old flat pill-nav-under-header pattern, and don't build a second, competing header/nav inside a page — the sidebar shell in `app/admin/layout.tsx` is the one nav surface.

## 7. Public Website (separate surface)

The public pages (`/`, `/about-us`, `/contact`, `/careers`) are **light-mode only, always** (ticket 09 — enforced via `proxy.ts` regardless of visitor OS preference or any admin's stored theme). They are content pages, not the admin tool:

- Background stays `bg-white`; don't apply the admin panel's sidebar/dark surface treatment here.
- Reuse the same typography scale (§4) and button shapes (§3) for visual continuity between the two surfaces, but keep layout content-first (heading, body copy, image/text blocks from Website Content) rather than the admin's dense list/form patterns.
- No admin chrome (no theme toggle, no nav pills to `/admin/*`) ever renders on these routes.
