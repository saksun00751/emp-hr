"use server";

import { revalidatePath } from "next/cache";
import {
  createLeaveType,
  renameLeaveType,
  saveLeaveTypeRules,
  setLeaveTypeActive,
} from "@/lib/leave-types";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind /admin/leave/types — thin wrappers around
 * lib/leave-types.ts, same precedent as app/admin/worksites/actions.ts.
 */

export interface LeaveTypesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function revalidate() {
  revalidatePath("/admin/leave/types");
  revalidatePath("/admin/leave");
  revalidatePath("/admin/leave/balances");
}

export async function createLeaveTypeAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const name = formData.get("name")?.toString() ?? "";
  const supabase = await createServerActionSupabaseClient();

  try {
    const type = await createLeaveType(supabase, { name });
    revalidate();
    return { notice: `เพิ่มประเภทการลา "${type.name}" แล้ว อย่าลืมตั้งสิทธิ์` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มประเภทการลาได้") };
  }
}

export async function renameLeaveTypeAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const id = formData.get("leaveTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการลา" };
  const supabase = await createServerActionSupabaseClient();

  try {
    await renameLeaveType(supabase, id, formData.get("name")?.toString() ?? "");
    revalidate();
    return { notice: "แก้ไขชื่อประเภทการลาเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขประเภทการลาได้") };
  }
}

export async function setLeaveTypeActiveAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const id = formData.get("leaveTypeId")?.toString() ?? "";
  const active = formData.get("active")?.toString() === "yes";
  if (!id) return { error: "ไม่พบรหัสประเภทการลา" };
  const supabase = await createServerActionSupabaseClient();

  try {
    await setLeaveTypeActive(supabase, id, active);
    revalidate();
    return { notice: active ? "เปิดใช้งานประเภทการลาแล้ว" : "ปิดใช้งานประเภทการลาแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะประเภทการลาได้") };
  }
}

export async function saveLeaveTypeRulesAction(_prev: LeaveTypesActionState, formData: FormData): Promise<LeaveTypesActionState> {
  const id = formData.get("leaveTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการลา" };
  const years = formData.getAll("minYears").map(String);
  const days = formData.getAll("days").map(String);
  const supabase = await createServerActionSupabaseClient();
  try {
    if (years.some((y) => y.trim() === "") || days.some((d) => d.trim() === "")) throw new Error("กรุณากรอกขั้นอายุงานให้ครบ");
    await saveLeaveTypeRules(supabase, id, {
      tiers: years.map((y, i) => ({ minYears: Number(y), days: Number(days[i]) })),
      carryOverMaxDays: Number(formData.get("carryOverMaxDays")?.toString() || "0"),
    });
    revalidate();
    return { notice: "บันทึกสิทธิ์การลาแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถบันทึกได้" };
  }
}
