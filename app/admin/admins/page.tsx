import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins, listOwners } from "@/lib/admins";
import { listPermissionPresets } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateAdminForm } from "./create-admin-form";
import { AdminDirectory } from "./admin-directory";
import { ShieldUser } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { GuideButton } from "@/app/admin/_components/guide-button";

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

  const [admins, owners, presets] = await Promise.all([listAdmins(supabase), listOwners(supabase), listPermissionPresets(supabase)]);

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
        {admins.length > 0 && <CreateAdminForm presets={presets} />}
        <GuideButton guide="admins" />
      </div>

      {admins.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-primary/25 bg-card px-5 py-16 text-center">
          <span className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ShieldUser aria-hidden="true" /></span>
          <h2 className="font-semibold">ยังไม่มีผู้ดูแลระบบ</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">สร้างบัญชีเพื่อมอบหมายให้บุคคลอื่นช่วยดูแลข้อมูลในระบบ</p>
          <div className="mt-5"><CreateAdminForm presets={presets} /></div>
        </div>
      ) : (
        <AdminDirectory admins={admins} presets={presets} />
      )}

      <section>
        <div className="mb-3"><h2 className="font-semibold">เจ้าของระบบ</h2><p className="mt-1 text-xs text-muted-foreground">เข้าถึงได้ทุกอย่าง แสดงให้ดูอย่างเดียว</p></div>
        <ul className="admin-panel divide-y divide-border overflow-hidden">
          {owners.map((owner) => (
            <li key={owner.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{owner.display_name}</p>
                <p className="truncate text-xs text-muted-foreground">@{owner.username}{owner.contact_phone ? ` · ${owner.contact_phone}` : ""}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {owner.id === profile.id && <Badge variant="secondary">บัญชีของคุณ</Badge>}
                {!owner.is_active && <Badge variant="outline">ปิดใช้งาน</Badge>}
                {owner.must_change_password && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">รอเปลี่ยนรหัสผ่าน</Badge>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
