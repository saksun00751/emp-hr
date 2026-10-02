import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listDepartments, PermissionDeniedError } from "@/lib/departments";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateDepartmentForm } from "./create-department-form";
import { CreatePositionForm } from "./create-position-form";
import { DeletePositionForm } from "./delete-position-form";
import { DeleteDepartmentForm } from "./delete-department-form";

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
        {canCreate && <CreateDepartmentForm />}
      </div>

      {departments.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">ยังไม่มีแผนก</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {departments.map((department) => (
            <li
              key={department.id}
              className="admin-panel p-4 transition duration-200 hover:-translate-y-0.5 hover:border-primary/30"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">{department.name}</h2>
                {canCreate && <CreatePositionForm departmentId={department.id} departmentName={department.name} />}
              </div>
              {department.positions.length > 0 ? (
                <ul className="mt-3 space-y-1 border-l-2 border-blue-100 pl-3 dark:border-blue-950">
                  {department.positions.map((position) => (
                    <li key={position.id} className="flex items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-300">
                      <span className="min-w-0 break-words">{position.name}</span>
                      {canDelete && <DeletePositionForm positionId={position.id} positionName={position.name} />}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-3 text-xs text-slate-400">ยังไม่มีตำแหน่ง</p>}
              {canDelete && (
                <div className="mt-4 flex justify-end border-t pt-3">
                  <DeleteDepartmentForm departmentId={department.id} departmentName={department.name} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
