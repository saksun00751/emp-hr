import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = {
  title: "ตั้งรหัสผ่านใหม่",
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
    <div data-theme-content className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-popover p-6 text-popover-foreground shadow-sm ring-1 ring-foreground/10">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">ตั้งรหัสผ่านใหม่</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            บัญชีของคุณใช้รหัสผ่านชั่วคราวอยู่ กรุณาตั้งรหัสผ่านใหม่เพื่อเข้าใช้งานระบบผู้ดูแล
          </p>
        </div>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
