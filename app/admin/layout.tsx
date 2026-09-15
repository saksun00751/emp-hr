import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ThemeToggle } from "@/components/theme-toggle";
import { logoutAction } from "./actions";

const NAV_LINK_CLASS =
  "self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]";

/**
 * Ticket 03: server-side gate for every route under /admin, not just the
 * top-level page. A layout wraps all of its segment's pages, so this
 * check runs before any current or future admin route renders — a direct
 * navigation to some other /admin/* route can't bypass the
 * forced-password-change requirement just because that route's own page
 * component doesn't happen to check for it.
 *
 * `redirect()` throws internally and is caught by Next.js before the
 * child page renders, so an account with `must_change_password = true`
 * never reaches any admin route's content, only /change-password.
 *
 * Ticket 06: also the single place the theme toggle control is rendered
 * (per the ticket's own suggested location), so it's automatically
 * visible on every current /admin/* screen (/admin, /admin/admins,
 * /admin/permissions) without each page needing its own copy. Deliberately
 * NOT placed on /login or /change-password (outside this layout's route
 * segment): at /login there's no signed-in account yet to persist a
 * preference against, and /change-password is a narrow, single-purpose
 * gate a signed-in account passes through once. Both routes still *render*
 * in whatever theme is already in effect (system default, or a returning
 * account's stored preference for /change-password) via app/layout.tsx —
 * they just don't offer the control to change it.
 *
 * **UI pass (DESIGN.md)**: the nav links that used to live only on
 * `/admin` (app/admin/page.tsx) have moved here, since this layout wraps
 * every `/admin/*` route — before this change, navigating into e.g.
 * `/admin/employees` left no way back to the other sections except the
 * browser's back button. This is now the one persistent header for the
 * whole admin panel: brand name, permission-gated section links, account
 * identity, logout, and the theme toggle, all in one place per every
 * screen.
 */
export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (requiresPasswordChange(profile)) {
    redirect("/change-password");
  }

  // canPerform short-circuits Owners to true on every resource, so these
  // three checks alone (no separate `profile.role === "owner"` branch
  // needed below) already cover both "I'm the Owner" and "I'm an Admin
  // with this specific read grant" — see lib/permissions.ts.
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canViewEmployees = canPerform(profile, "employees", "read", grants);
  const canViewWebsiteContent = canPerform(
    profile,
    "website_content",
    "read",
    grants
  );
  const canViewCompanySettings = canPerform(
    profile,
    "company_settings",
    "read",
    grants
  );

  return (
    <>
      <header className="border-b border-black/[.08] bg-zinc-50 dark:border-white/[.1] dark:bg-black">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
          <div className="flex items-center gap-2">
            <Link href="/admin" className="text-lg font-semibold">
              Emp-HR
            </Link>
            <span className="text-sm text-zinc-500 dark:text-zinc-500">
              {profile.username} · {profile.role}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle initialPreference={profile.theme_preference} />
            <form action={logoutAction}>
              <button type="submit" className={NAV_LINK_CLASS}>
                Log out
              </button>
            </form>
          </div>
        </div>
        <nav className="flex flex-wrap items-center gap-2 px-6 pb-3">
          {canViewEmployees && (
            <Link href="/admin/employees" className={NAV_LINK_CLASS}>
              Employees
            </Link>
          )}
          {canViewWebsiteContent && (
            <Link href="/admin/website-content" className={NAV_LINK_CLASS}>
              Website Content
            </Link>
          )}
          {canViewCompanySettings && (
            <Link href="/admin/settings" className={NAV_LINK_CLASS}>
              Company Settings
            </Link>
          )}
          {profile.role === "owner" && (
            <>
              <Link href="/admin/admins" className={NAV_LINK_CLASS}>
                Manage Admins
              </Link>
              <Link href="/admin/permissions" className={NAV_LINK_CLASS}>
                Permission matrix
              </Link>
            </>
          )}
        </nav>
      </header>
      {children}
    </>
  );
}
