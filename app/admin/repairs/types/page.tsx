import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAllRepairTypes, PermissionDeniedError } from "@/lib/repair-types";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateRepairTypeForm } from "./create-repair-type-form";
import { RepairTypeRow } from "./repair-type-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "ประเภทการซ่อม",
};

export default async function RepairTypesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "repairs", "create", grants);
  const canUpdate = canPerform(profile, "repairs", "update", grants);
  const canDelete = canPerform(profile, "repairs", "delete", grants);

  let types;
  try {
    types = await listAllRepairTypes(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ประเภทการซ่อม</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูการตั้งค่าแจ้งซ่อม กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>repairs:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">
            <Link href="/admin/repairs" className="hover:underline">แจ้งซ่อม</Link> / ประเภทการซ่อม
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">ประเภทการซ่อม</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ประเภทที่เปิดใช้งานจะแสดงให้พนักงานเลือกในแอปตามลำดับที่กำหนด
          </p>
        </div>
        {canCreate && <CreateRepairTypeForm />}
        <GuideButton guide="repairTypes" />
      </div>

      {types.length === 0 ? (
        <p className="admin-empty">ยังไม่มีประเภทการซ่อม — เพิ่มประเภทแรก เช่น รถประจำตัว เครื่องจักร อุปกรณ์</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {types.map((type) => (
            <RepairTypeRow key={type.id} repairType={type} canUpdate={canUpdate} canDelete={canDelete} />
          ))}
        </ul>
      )}
    </div>
  );
}
