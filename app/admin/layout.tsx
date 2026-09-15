import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ThemeToggle } from "@/components/theme-toggle";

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

  return (
    <>
      <div className="flex justify-end border-b border-black/[.08] bg-zinc-50 px-6 py-2 dark:border-white/[.1] dark:bg-black">
        <ThemeToggle initialPreference={profile.theme_preference} />
      </div>
      {children}
    </>
  );
}
