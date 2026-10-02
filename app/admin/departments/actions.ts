"use server";

import { revalidatePath } from "next/cache";
import { createDepartment, createDepartmentPosition, deleteDepartment, deleteDepartmentPosition } from "@/lib/departments";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface DepartmentsActionState {
  error?: string;
  notice?: string;
}

export async function deleteDepartmentAction(
  _prevState: DepartmentsActionState,
  formData: FormData
): Promise<DepartmentsActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteDepartment(supabase, formData.get("departmentId")?.toString() ?? "");
    revalidatePath("/admin/departments");
    revalidatePath("/admin/employees");
    return { notice: "ลบแผนกเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถลบแผนกได้" };
  }
}

export async function deleteDepartmentPositionAction(
  _prevState: DepartmentsActionState,
  formData: FormData
): Promise<DepartmentsActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteDepartmentPosition(supabase, formData.get("positionId")?.toString() ?? "");
    revalidatePath("/admin/departments");
    revalidatePath("/admin/employees");
    return { notice: "ลบตำแหน่งเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถลบตำแหน่งได้" };
  }
}

export async function createDepartmentPositionAction(
  _prevState: DepartmentsActionState,
  formData: FormData
): Promise<DepartmentsActionState> {
  const departmentId = formData.get("departmentId")?.toString() ?? "";
  const name = formData.get("name")?.toString().trim() ?? "";
  const supabase = await createServerActionSupabaseClient();
  try {
    const position = await createDepartmentPosition(supabase, { departmentId, name });
    revalidatePath("/admin/departments");
    revalidatePath("/admin/employees");
    return { notice: `เพิ่มตำแหน่ง “${position.name}” เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถเพิ่มตำแหน่งได้" };
  }
}

export async function createDepartmentAction(
  _prevState: DepartmentsActionState,
  formData: FormData
): Promise<DepartmentsActionState> {
  const name = formData.get("name")?.toString().trim() ?? "";

  if (!name) {
    return { error: "กรุณากรอกชื่อแผนก" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const department = await createDepartment(supabase, { name });
    revalidatePath("/admin/departments");
    return { notice: `เพิ่มแผนก "${department.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "ไม่สามารถเพิ่มแผนกได้",
    };
  }
}
