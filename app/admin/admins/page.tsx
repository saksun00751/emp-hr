import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateAdminForm } from "./create-admin-form";
import { AdminDirectory } from "./admin-directory";
import { ShieldUser } from "lucide-react";

export const metadata = {
  title: "จัดการผู้ดูแลระบบ",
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
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">การควบคุมการเข้าถึง</p>
          <h1 className="text-3xl font-semibold tracking-tight">บัญชีผู้ดูแลระบบ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            สร้างบัญชีและจัดการสถานะผู้ดูแลระบบโดยแยกจากข้อมูลพนักงาน
          </p>
        </div>
        {admins.length > 0 && <CreateAdminForm />}
      </div>

      {admins.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-primary/25 bg-card px-5 py-16 text-center">
          <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldUser aria-hidden="true" /></span>
          <h2 className="font-semibold">ยังไม่มีผู้ดูแลระบบ</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">สร้างบัญชีเพื่อมอบหมายให้บุคคลอื่นช่วยดูแลข้อมูลในระบบ</p>
          <div className="mt-5"><CreateAdminForm /></div>
        </div>
      ) : (
        <AdminDirectory admins={admins} />
      )}
    </div>
  );
}
