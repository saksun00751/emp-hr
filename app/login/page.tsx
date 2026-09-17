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
    <div className="grid min-h-screen flex-1 bg-slate-100 dark:bg-slate-950 lg:grid-cols-[1.1fr_0.9fr]">
      <section className="hidden flex-col justify-between bg-slate-950 p-12 text-white lg:flex">
        <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-blue-600 text-sm font-bold">EH</span><div><p className="font-semibold">Emp-HR</p><p className="text-xs uppercase tracking-[0.18em] text-slate-400">Back office</p></div></div>
        <div className="max-w-lg"><p className="mb-5 text-xs font-semibold uppercase tracking-[0.18em] text-blue-400">Operations workspace</p><h1 className="text-5xl font-semibold leading-[1.08] tracking-tight">Your people operations, in one place.</h1><p className="mt-5 max-w-md text-sm leading-6 text-slate-400">Manage employee records, administrator access and company settings.</p></div>
        <p className="text-xs text-slate-600">Secure access for authorized staff</p>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
      <div className="flex w-full max-w-sm flex-col gap-7">
        <div className="flex items-center gap-3 lg:hidden"><span className="grid size-10 place-items-center rounded-xl bg-blue-600 text-sm font-bold text-white">EH</span><span className="font-semibold">Emp-HR</span></div>
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">Authorized access</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">Sign in to your workspace</h2><p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Enter your owner or administrator credentials.</p></div>
        <LoginForm />
      </div>
      </section>
    </div>
  );
}
