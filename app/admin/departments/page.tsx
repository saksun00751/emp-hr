import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listDepartments, PermissionDeniedError } from "@/lib/departments";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { DepartmentBrowser } from "./department-browser";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "แผนก",
};

export default async function DepartmentsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "departments", "create", grants);
  const canDelete = canPerform(profile, "departments", "delete", grants);

  let departments;
  try {
    departments = await listDepartments(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">แผนก</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลแผนก กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>departments:read</code> ในหน้าสิทธิ์การเข้าถึง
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
          <p className="admin-eyebrow">โครงสร้างองค์กร</p>
          <h1 className="text-3xl font-semibold tracking-tight">แผนก</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            จัดการรายชื่อแผนกและตำแหน่งย่อยที่ใช้กำหนดสังกัดของพนักงาน
          </p>
        </div>
        <GuideButton guide="departments" />
      </div>

      <DepartmentBrowser departments={departments} canCreate={canCreate} canDelete={canDelete} />
    </div>
  );
}
