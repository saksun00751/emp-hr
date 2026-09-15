import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { LoginForm } from "./login-form";

export const metadata = {
  title: "Sign in - Emp-HR",
};

export default async function LoginPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (profile) {
    redirect(requiresPasswordChange(profile) ? "/change-password" : "/admin");
  }

  return (
    <div className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg border border-black/[.1] bg-white p-6 dark:border-white/[.15] dark:bg-zinc-900">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Emp-HR</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Owner/Admin access only. Use your username and password.
          </p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
