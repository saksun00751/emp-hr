import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { listEmployees, EMPLOYMENT_STATUS_LABELS, PermissionDeniedError } from "@/lib/employees";
import { listDepartments } from "@/lib/departments";
import type { Department } from "@/lib/departments";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { listThaiAddresses, type ThaiProvince } from "@/lib/thai-addresses";
import { CreateEmployeeForm } from "./create-employee-form";
import { EmployeeDirectory } from "./employee-directory";
import { QuickCreateUserForm } from "./quick-create-user-form";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "พนักงาน",
};

/**
 * Employee CRUD over the full HR data model (Person + Employment [+
 * emergency contact], see lib/employees.ts), gated by the `employees`
 * permission-matrix resource. An Owner always passes (`canPerform`'s
 * short-circuit); an Admin needs the matching grant, read via
 * `getOwnGrants`.
 *
 * `canUpdate`/`canCreate`/`canDelete` here decide what's *rendered*
 * (create form, per-row edit/delete controls) — the real gate is
 * `lib/employees.ts` + the `people`/`employments`/`emergency_contacts`
 * RLS policies, which this page doesn't bypass: `listEmployees` itself
 * calls `requireCan(supabase, "read")` before querying, so an Admin with
 * no `employees:read` grant at all gets a caught `PermissionDeniedError`
 * below instead of an empty list.
 *
 * Departments are fetched best-effort for the department picker in the
 * create/edit modals — an Admin with `employees:create`/`update` but no
 * `departments:read` grant just sees an empty picker rather than the
 * whole page failing.
 */
export default async function EmployeesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "employees", "create", grants);
  const canUpdate = canPerform(profile, "employees", "update", grants);
  const canDelete = canPerform(profile, "employees", "delete", grants);

  let employees;
  try {
    employees = await listEmployees(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">พนักงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลพนักงาน กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>employees:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  let departments: Department[] = [];
  let thaiAddresses: ThaiProvince[] = [];
  if (canCreate || canUpdate) {
    try {
      departments = await listDepartments(supabase);
    } catch {
      departments = [];
    }
    thaiAddresses = await listThaiAddresses(supabase);
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">งานบุคคล</p>
          <h1 className="text-3xl font-semibold tracking-tight">พนักงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            จัดการข้อมูลพนักงานแบบเต็มรูปแบบ ทั้งข้อมูลส่วนตัว ที่อยู่ เอกสารประจำตัว ผู้ติดต่อฉุกเฉิน และข้อมูลการจ้างงาน
          </p>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {canCreate && (
            <>
              <CreateEmployeeForm
                departments={departments}
                thaiAddresses={thaiAddresses}
              />
              <QuickCreateUserForm />
            </>
          )}
          <GuideButton guide="employees" />
        </div>
      </div>

      {employees.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ยังไม่มีข้อมูลพนักงาน
        </p>
      ) : (
        <EmployeeDirectory employees={employees} departments={departments} canUpdate={canUpdate} canDelete={canDelete} statusLabels={EMPLOYMENT_STATUS_LABELS} thaiAddresses={thaiAddresses} />
      )}
    </div>
  );
}
