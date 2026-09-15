import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getOwnLinkedEmployee } from "@/lib/employees";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { logoutAction } from "./actions";

export const metadata = {
  title: "Admin panel - Emp-HR",
};

/**
 * Minimal authenticated admin panel shell (ticket 02's acceptance
 * criterion: "proof of an authenticated session"). No feature content —
 * Employees/Website Content/Company Settings CRUD and the permission
 * matrix are later tickets.
 */
export default async function AdminPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const linkedEmployee = await getOwnLinkedEmployee(supabase, profile);
  const grants = await getOwnGrants(supabase);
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
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Admin panel</h1>
        <form action={logoutAction}>
          <button
            type="submit"
            className="rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            Log out
          </button>
        </form>
      </div>
      <p className="text-zinc-700 dark:text-zinc-300">
        Logged in as <span className="font-medium">{profile.username}</span>{" "}
        ({profile.role})
      </p>
      {linkedEmployee && (
        <div className="rounded-lg border border-black/[.1] bg-white px-4 py-3 text-sm dark:border-white/[.15] dark:bg-[#111]">
          <p className="text-zinc-500 dark:text-zinc-400">Linked employee record</p>
          <p className="font-medium">
            {linkedEmployee.name} — {linkedEmployee.position}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          href="/admin/employees"
          className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
        >
          Employees
        </Link>
        {canViewWebsiteContent && (
          <Link
            href="/admin/website-content"
            className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            Website Content
          </Link>
        )}
        {canViewCompanySettings && (
          <Link
            href="/admin/settings"
            className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            Company Settings
          </Link>
        )}
      </div>
      {profile.role === "owner" && (
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/admins"
            className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            Manage Admins
          </Link>
          <Link
            href="/admin/permissions"
            className="self-start rounded-full border border-black/[.15] px-4 py-1.5 text-sm transition-colors hover:bg-black/[.04] dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            Permission matrix
          </Link>
        </div>
      )}
    </div>
  );
}
