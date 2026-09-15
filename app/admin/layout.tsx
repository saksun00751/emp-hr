import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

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

  return <>{children}</>;
}
