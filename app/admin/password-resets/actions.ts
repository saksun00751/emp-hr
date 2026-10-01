"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { completePasswordReset, rejectPasswordReset } from "@/lib/password-resets";

export interface ResetActionState { error?: string; notice?: string; temporaryPassword?: string }

export async function completeResetAction(_previous: ResetActionState, form: FormData): Promise<ResetActionState> {
  const id = form.get("requestId")?.toString() ?? "";
  const password = form.get("temporaryPassword")?.toString() ?? "";
  try {
    await completePasswordReset(await createServerActionSupabaseClient(), id, password);
    // No revalidatePath here: the row would vanish (and the dialog with it) before HR can read the password.
    // The dialog refreshes the list when it is closed.
    return { notice: "ตั้งรหัสผ่านชั่วคราวแล้ว", temporaryPassword: password.trim() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ตั้งรหัสผ่านไม่สำเร็จ" };
  }
}

export async function rejectResetAction(_previous: ResetActionState, form: FormData): Promise<ResetActionState> {
  const id = form.get("requestId")?.toString() ?? "";
  const note = form.get("note")?.toString() ?? null;
  try {
    await rejectPasswordReset(await createServerActionSupabaseClient(), id, note);
    revalidatePath("/admin/password-resets");
    return { notice: "บันทึกการปฏิเสธแล้ว" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "บันทึกไม่สำเร็จ" };
  }
}
