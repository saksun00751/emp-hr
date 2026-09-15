import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = {
  title: "Set a new password - Emp-HR",
};

/**
 * Ticket 03: forced password-change screen. Reached either by the login
 * redirect (an account with `must_change_password = true` signing in) or
 * by the /admin layout bouncing a direct navigation back here. Not itself
 * inside the /admin route segment, so it isn't subject to that layout's
 * own redirect-to-here check (which would otherwise loop).
 */
export default async function ChangePasswordPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (!requiresPasswordChange(profile)) {
    redirect("/admin");
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg border border-black/[.1] bg-white p-6 dark:border-white/[.15] dark:bg-zinc-900">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Set a new password</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Your account has a temporary password. Choose a new password to
            continue to the admin panel.
          </p>
        </div>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
