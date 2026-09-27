"use server";

import { revalidatePath } from "next/cache";
import {
  createLeaveType,
  renameLeaveType,
  setBalanceForAll,
  setBalances,
  setLeaveTypeActive,
  parseBalanceDays,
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
}

export async function createLeaveTypeAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const name = formData.get("name")?.toString() ?? "";
  const daysRaw = formData.get("defaultDays")?.toString().trim() ?? "";
  const supabase = await createServerActionSupabaseClient();

  try {
    const type = await createLeaveType(supabase, { name, defaultDays: daysRaw === "" ? null : parseBalanceDays(daysRaw) });
    revalidate();
    return {
      notice:
        type.balanceCount > 0
          ? `เพิ่มประเภทการลา "${type.name}" และให้โควตาพนักงาน ${type.balanceCount} คนแล้ว`
          : `เพิ่มประเภทการลา "${type.name}" เรียบร้อยแล้ว`,
    };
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

/** Saves the per-employee quota table. Inputs are named `days:<personId>`; blank = leave unchanged. */
export async function saveBalancesAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const id = formData.get("leaveTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการลา" };

  const entries: { personId: string; days: number }[] = [];
  try {
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("days:")) continue;
      const raw = value.toString().trim();
      const original = formData.get(`orig:${key.slice(5)}`)?.toString() ?? "";
      if (raw === "" || raw === original) continue; // unchanged
      entries.push({ personId: key.slice(5), days: parseBalanceDays(raw) });
    }
  } catch (err) {
    return { error: errorMessage(err, "จำนวนวันไม่ถูกต้อง") };
  }
  if (entries.length === 0) return { notice: "ไม่มีการเปลี่ยนแปลง" };

  const supabase = await createServerActionSupabaseClient();
  try {
    const count = await setBalances(supabase, id, entries);
    revalidate();
    return { notice: `บันทึกโควตา ${count} คนเรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถบันทึกโควตาได้") };
  }
}

export async function setBalanceForAllAction(
  _prevState: LeaveTypesActionState,
  formData: FormData
): Promise<LeaveTypesActionState> {
  const id = formData.get("leaveTypeId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสประเภทการลา" };
  const overwrite = formData.get("overwrite")?.toString() === "yes";
  const supabase = await createServerActionSupabaseClient();

  try {
    const days = parseBalanceDays(formData.get("days")?.toString() ?? "");
    const count = await setBalanceForAll(supabase, id, days, overwrite);
    revalidate();
    return {
      notice: count === 0 ? "พนักงานทุกคนมีโควตาประเภทนี้แล้ว" : `ตั้งโควตา ${days} วันให้พนักงาน ${count} คนแล้ว`,
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถตั้งโควตาได้") };
  }
}
