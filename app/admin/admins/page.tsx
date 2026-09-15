import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateAdminForm } from "./create-admin-form";
import { AdminRow } from "./admin-row";

export const metadata = {
  title: "Manage Admins - Emp-HR",
};

/**
 * Ticket 04: Owner-only Admin account management. Per ADR-0003, this is
 * never delegable to an Admin — the redirect below is a UX nicety only
 * (an Admin reaching this URL some other way, or calling `lib/admins.ts`
 * directly, is denied by that module's own `requireOwner` check and, at
 * the database layer, by the `profiles_owner_*` RLS policies — see
 * lib/admins.ts's docstring and tests/integration/admins.test.ts).
 */
export default async function AdminsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (profile.role !== "owner") {
    redirect("/admin");
  }

  const admins = await listAdmins(supabase);

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Manage Admins</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owner-exclusive: create, rename, force-reset passwords, deactivate,
          or delete Admin accounts, and optionally link one to an Employee
          record.
        </p>
      </div>

      <CreateAdminForm />

      {admins.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No Admin accounts yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {admins.map((admin) => (
            <AdminRow key={admin.id} admin={admin} />
          ))}
        </ul>
      )}
    </div>
  );
}
