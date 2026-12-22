import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAllLeaveTypes, PermissionDeniedError } from "@/lib/leave-types";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateLeaveTypeForm } from "./create-leave-type-form";
import { LeaveTypeRow } from "./leave-type-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "ประเภทการลา",
};

export default async function LeaveTypesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "leave", "create", grants);
  const canUpdate = canPerform(profile, "leave", "update", grants);
  const canDelete = canPerform(profile, "leave", "delete", grants);

  let types;
  try {
    types = await listAllLeaveTypes(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ประเภทการลา</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูการตั้งค่าการลา กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>leave:read</code> ในหน้าสิทธิ์การเข้าถึง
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
            <Link href="/admin/leave" className="hover:underline">การลางาน</Link> / ประเภทการลา
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">ประเภทการลา</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ประเภทที่เปิดใช้งานจะแสดงในแอปพนักงาน สิทธิ์ต่อปีคิดตามอายุงาน พนักงานยื่นลาได้เมื่อมีวันคงเหลือ
          </p>
        </div>
        {canCreate && <CreateLeaveTypeForm />}
        <GuideButton guide="leaveTypes" />
      </div>

      {types.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ยังไม่มีประเภทการลา — เพิ่มประเภทแรก เช่น ลาพักร้อน ลาป่วย ลากิจ
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {types.map((type) => (
            <LeaveTypeRow
              key={type.id}
              leaveType={type}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
