import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { countEligibleEmployees, listAllLeaveTypes, listLeaveTypeBalances, PermissionDeniedError } from "@/lib/leave-types";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateLeaveTypeForm } from "./create-leave-type-form";
import { LeaveTypeRow } from "./leave-type-row";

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
  let balances;
  let employeeCount;
  try {
    types = await listAllLeaveTypes(supabase);
    [balances, employeeCount] = await Promise.all([
      Promise.all(types.map((t) => listLeaveTypeBalances(supabase, t.id))),
      countEligibleEmployees(supabase),
    ]);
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
          <h1 className="text-3xl font-semibold tracking-tight">ประเภทการลาและโควตา</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ประเภทที่เปิดใช้งานจะแสดงในแอปพนักงาน พนักงานยื่นลาได้เฉพาะประเภทที่มีโควตาเท่านั้น
          </p>
        </div>
        {canCreate && <CreateLeaveTypeForm employeeCount={employeeCount} canGrant={canUpdate} />}
      </div>

      {types.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ยังไม่มีประเภทการลา — เพิ่มประเภทแรก เช่น ลาพักร้อน ลาป่วย ลากิจ
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {types.map((type, i) => (
            <LeaveTypeRow
              key={type.id}
              leaveType={type}
              balances={balances[i]}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
