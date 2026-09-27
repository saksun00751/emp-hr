"use server";

import { revalidatePath } from "next/cache";
import { deleteAttendanceRecord, updateAttendanceRecord } from "@/lib/attendance-admin";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind /admin/attendance — thin wrappers around
 * lib/attendance-admin.ts, same precedent as app/admin/worksites/actions.ts.
 */

export interface AttendanceActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function updateAttendanceAction(
  _prevState: AttendanceActionState,
  formData: FormData
): Promise<AttendanceActionState> {
  const id = formData.get("recordId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสบันทึก" };
  const supabase = await createServerActionSupabaseClient();

  try {
    await updateAttendanceRecord(supabase, id, {
      clockIn: formData.get("clockIn")?.toString() ?? "",
      clockOut: formData.get("clockOut")?.toString() ?? null,
    });
    revalidatePath("/admin/attendance");
    return { notice: "แก้ไขเวลาเข้า-ออกงานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขบันทึกได้") };
  }
}

export async function deleteAttendanceAction(
  _prevState: AttendanceActionState,
  formData: FormData
): Promise<AttendanceActionState> {
  const id = formData.get("recordId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสบันทึก" };
  const supabase = await createServerActionSupabaseClient();

  try {
    await deleteAttendanceRecord(supabase, id);
    revalidatePath("/admin/attendance");
    return { notice: "ลบบันทึกเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถลบบันทึกได้") };
  }
}
