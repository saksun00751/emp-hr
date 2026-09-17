import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ThemeToggle } from "@/components/theme-toggle";
import { AdminSidebarNav, type AdminNavLink } from "@/components/admin-sidebar-nav";
import { logoutAction } from "./actions";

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
 * Ticket 06: also the single place the theme toggle control is rendered,
 * so it's automatically visible on every /admin/* screen. Deliberately
 * NOT placed on /login or /change-password (outside this layout's route
 * segment): at /login there's no signed-in account yet to persist a
 * preference against, and /change-password is a narrow, single-purpose
 * gate a signed-in account passes through once.
 *
 * **UI pass (DESIGN.md, "back office" restructure)**: this is now a
 * sidebar shell, not a top header bar — the standard back-office layout
 * (persistent left nav, content to the right) instead of the flat
 * pill-nav-under-a-header this app started with. The permission-gated
 * link list is still computed server-side here (same `canPerform` checks
 * as before); only the *rendering* of that list — which needs the active
 * route for highlighting — moved into the client-side
 * `AdminSidebarNav`, since `usePathname()` isn't available in this async
 * Server Component.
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
  const canViewCompanySettings = canPerform(
    profile,
    "company_settings",
    "read",
    grants
  );

  const navLinks: AdminNavLink[] = [{ href: "/admin", label: "Dashboard" }];
  if (canViewEmployees) {
    navLinks.push({ href: "/admin/employees", label: "Employees", description: "People records" });
  }
  if (canViewCompanySettings) {
    navLinks.push({ href: "/admin/settings", label: "Company Settings", description: "Brand and theme" });
  }
  if (profile.role === "owner") {
    navLinks.push(
      { href: "/admin/admins", label: "Manage Admins", description: "Accounts and access" },
      { href: "/admin/permissions", label: "Permission Matrix", description: "Role permissions" }
    );
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-[#f5f4fa] text-slate-900 dark:bg-[#0f1117] dark:text-slate-100 lg:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-violet-100 bg-[#fbfaff] lg:sticky lg:top-0 lg:h-screen lg:w-[248px] lg:border-b-0 lg:border-r dark:border-slate-800 dark:bg-[#171522]">
        <Link
          href="/admin"
          className="flex items-center gap-3 border-b border-slate-100 px-6 py-6 dark:border-slate-800"
        >
          <span className="grid size-10 place-items-center rounded-xl bg-violet-600 text-sm font-bold text-white shadow-sm shadow-violet-300/40">EH</span>
          <span>
            <span className="block text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">Emp-HR</span>
            <span className="block text-[11px] uppercase tracking-[0.18em] text-violet-500">Admin workspace</span>
          </span>
        </Link>
        <div className="flex flex-1 flex-col justify-between gap-5 overflow-y-auto p-3 lg:p-4">
          <AdminSidebarNav links={navLinks} />
          <div className="hidden flex-col gap-3 border-t border-slate-100 pt-4 lg:flex dark:border-slate-800">
            <div className="flex items-center gap-3 px-1 text-xs text-slate-500">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">{profile.username.slice(0, 2).toUpperCase()}</span>
              <div className="min-w-0">
              <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                {profile.username}
              </div>
              <div className="capitalize">{profile.role} account</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle initialPreference={profile.theme_preference} />
              <form action={logoutAction} className="flex-1">
                <button
                  type="submit"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Log out
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="flex h-[72px] items-center justify-between border-b border-slate-200/70 bg-white px-5 shadow-[0_1px_8px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-slate-900 lg:px-10">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-violet-500">Emp-HR / Workspace</p>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Human Resources</p>
          </div><div className="hidden items-center gap-3 sm:flex"><div className="flex h-9 w-56 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-400 dark:border-slate-700 dark:bg-slate-800">Search workspace <span className="ml-auto rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] dark:border-slate-600 dark:bg-slate-700">⌘ K</span></div><span className="size-2 rounded-full bg-emerald-500" title="Online" /></div>
          <div className="flex items-center gap-2 lg:hidden">
            <span className="text-xs text-slate-500">{profile.username}</span>
            <form action={logoutAction}><button className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700">Log out</button></form>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
