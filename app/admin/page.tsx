import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getOwnLinkedEmployee } from "@/lib/employees";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export const metadata = {
  title: "Admin panel - Emp-HR",
};

/**
 * Dashboard/welcome content for the admin panel. Navigation, account
 * identity, logout, and the theme toggle all live in the persistent
 * header now (app/admin/layout.tsx, per the DESIGN.md UI pass) — this
 * page only owns content specific to landing here, not chrome shared by
 * every /admin/* route.
 */
export default async function AdminPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const linkedEmployee = await getOwnLinkedEmployee(supabase, profile);

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Admin panel</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Welcome back, {profile.username}.
        </p>
      </div>
      {linkedEmployee && (
        <div className="max-w-sm rounded-lg border border-black/[.1] bg-white px-4 py-3 text-sm dark:border-white/[.15] dark:bg-zinc-900">
          <p className="text-zinc-500 dark:text-zinc-400">Linked employee record</p>
          <p className="font-medium">
            {linkedEmployee.name} — {linkedEmployee.position}
          </p>
        </div>
      )}
    </div>
  );
}
