"use server";

import { revalidatePath } from "next/cache";
import {
  createEmployee,
  deleteEmployee,
  resetEmployeeAppPassword,
  updateEmployee,
  type CreateEmployeeInput,
  type EmploymentStatus,
} from "@/lib/employees";
import { upload as uploadPayslip } from "@/lib/payslips";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/employees UI. Thin wrappers around
 * `lib/employees.ts` — no business logic here, per the spec's "UI contains
 * no business logic" testing decision. Every function in lib/employees.ts
 * re-checks the permission matrix itself (and RLS backs that up at the
 * database layer), so a caller without the grant is denied regardless of
 * what this layer does — it exists only to surface a readable message,
 * same precedent as app/admin/admins/actions.ts.
 */

export interface EmployeesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function readInput(formData: FormData): CreateEmployeeInput {
  const str = (key: string) => formData.get(key)?.toString().trim() || null;

  return {
    person: {
      prefix: str("prefix"),
      firstName: formData.get("firstName")?.toString().trim() ?? "",
      lastName: formData.get("lastName")?.toString().trim() ?? "",
      nickname: str("nickname"),
      email: str("email"),
      phone: str("phone"),
      addressHouseNumber: str("addressHouseNumber"),
      addressRoad: str("addressRoad"),
      addressSoi: str("addressSoi"),
      addressTambon: str("addressTambon"),
      addressAmphoe: str("addressAmphoe"),
      addressProvince: str("addressProvince"),
      addressPostalCode: str("addressPostalCode"),
      dateOfBirth: str("dateOfBirth"),
      nationality: str("nationality"),
      identityDocumentType:
        (str("identityDocumentType") as "thai_id" | "passport" | null) ?? null,
      identityDocumentNumber: str("identityDocumentNumber"),
      appPassword: str("appPassword"),
    },
    employment: {
      position: str("position") ?? undefined,
      positionId: str("positionId"),
      departmentId: str("departmentId"),
      startDate: formData.get("startDate")?.toString().trim() ?? "",
      probationEndDate: str("probationEndDate"),
      status: (str("status") as EmploymentStatus | null) ?? "probation",
      effectiveDate: str("effectiveDate"),
      statusReason: str("statusReason"),
    },
    emergencyContact: {
      name: str("emergencyContactName"),
      relationship: str("emergencyContactRelationship"),
      phone: str("emergencyContactPhone"),
    },
  };
}

export async function createEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const supabase = await createServerActionSupabaseClient();

  try {
    const employee = await createEmployee(supabase, readInput(formData));
    revalidatePath("/admin/employees");
    return { notice: `เพิ่ม "${employee.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มพนักงานได้") };
  }
}

export async function createQuickEmployeeUserAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const supabase = await createServerActionSupabaseClient();
  const stringValue = (key: string) =>
    formData.get(key)?.toString().trim() ?? "";
  const bangkokToday = new Date(Date.now() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  try {
    const employee = await createEmployee(supabase, {
      person: {
        firstName: stringValue("firstName"),
        lastName: stringValue("lastName"),
        phone: stringValue("phone"),
        appPassword: stringValue("appPassword"),
      },
      employment: {
        position: "รอระบุข้อมูล",
        startDate: bangkokToday,
        status: "probation",
      },
    });

    revalidatePath("/admin/employees");
    return { notice: `สร้าง User สำหรับ “${employee.name}” เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถสร้าง User ได้") };
  }
}

export async function updateEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const personId = formData.get("personId")?.toString() ?? "";
  const employmentId = formData.get("employmentId")?.toString() ?? "";

  if (!personId || !employmentId) {
    return { error: "ไม่พบรหัสพนักงาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateEmployee(supabase, personId, employmentId, readInput(formData));
    revalidatePath("/admin/employees");
    return { notice: "แก้ไขข้อมูลเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขข้อมูลพนักงานได้") };
  }
}

export async function resetEmployeeAppPasswordAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const personId = formData.get("personId")?.toString() ?? "";
  const newPassword = formData.get("newAppPassword")?.toString() ?? "";

  if (!personId) {
    return { error: "ไม่พบรหัสพนักงาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await resetEmployeeAppPassword(supabase, personId, newPassword);
    revalidatePath("/admin/employees");
    return { notice: "ตั้งรหัสผ่านสำหรับเข้าใช้งาน APP เรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถตั้งรหัสผ่านได้") };
  }
}

export async function uploadPayslipAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const personId = formData.get("personId")?.toString() ?? "";
  const payPeriod = formData.get("payPeriod")?.toString() ?? "";
  const file = formData.get("file");

  if (!personId || !payPeriod) {
    return { error: "กรุณาเลือกเดือนของสลิปเงินเดือน" };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { error: "กรุณาเลือกไฟล์ PDF หรือรูปภาพ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await uploadPayslip(supabase, personId, `${payPeriod}-01`, file);
    revalidatePath("/admin/employees");
    return { notice: "อัปโหลดสลิปเงินเดือนเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถอัปโหลดสลิปเงินเดือนได้") };
  }
}

export async function deleteEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const personId = formData.get("personId")?.toString() ?? "";
  const employmentId = formData.get("employmentId")?.toString() ?? "";

  if (!personId || !employmentId) {
    return { error: "ไม่พบรหัสพนักงาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await deleteEmployee(supabase, personId, employmentId);
    revalidatePath("/admin/employees");
    return { notice: "ลบข้อมูลเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถลบข้อมูลพนักงานได้") };
  }
}
