"use server";

import { revalidatePath } from "next/cache";
import { createDepartment, createDepartmentPosition } from "@/lib/departments";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface DepartmentsActionState {
  error?: string;
  notice?: string;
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
