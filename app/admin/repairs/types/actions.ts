"use server";

import { revalidatePath } from "next/cache";
import { createRepairType, deleteRepairType, setRepairTypeActive, updateRepairType } from "@/lib/repair-types";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Actions behind /admin/repairs/types — thin wrappers around lib/repair-types.ts. */

export interface RepairTypesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function revalidate() {
  revalidatePath("/admin/repairs/types");
  revalidatePath("/admin/repairs");
}

function readInput(formData: FormData) {
  return {
    name: formData.get("name")?.toString() ?? "",
    sortOrder: formData.get("sortOrder")?.toString() ?? "",
  };
}

export async function createRepairTypeAction(_prev: RepairTypesActionState, formData: FormData): Promise<RepairTypesActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    const type = await createRepairType(supabase, readInput(formData));
    revalidate();
    return { notice: `เพิ่มประเภทการซ่อม "${type.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มประเภทการซ่อมได้") };
  }
}

export async function updateRepairTypeAction(_prev: RepairTypesActionState, formData: FormData): Promise<RepairTypesActionState> {
  const id = formData.get("repairTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการซ่อม" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await updateRepairType(supabase, id, readInput(formData));
    revalidate();
    return { notice: "แก้ไขประเภทการซ่อมเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขประเภทการซ่อมได้") };
  }
}

export async function setRepairTypeActiveAction(_prev: RepairTypesActionState, formData: FormData): Promise<RepairTypesActionState> {
  const id = formData.get("repairTypeId")?.toString() ?? "";
  const active = formData.get("active")?.toString() === "yes";
  if (!id) return { error: "ไม่พบรหัสประเภทการซ่อม" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await setRepairTypeActive(supabase, id, active);
    revalidate();
    return { notice: active ? "เปิดใช้งานประเภทการซ่อมแล้ว" : "ปิดใช้งานประเภทการซ่อมแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะประเภทการซ่อมได้") };
  }
}

export async function deleteRepairTypeAction(_prev: RepairTypesActionState, formData: FormData): Promise<RepairTypesActionState> {
  const id = formData.get("repairTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการซ่อม" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteRepairType(supabase, id);
    revalidate();
    return { notice: "ลบประเภทการซ่อมแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถลบประเภทการซ่อมได้") };
  }
}
