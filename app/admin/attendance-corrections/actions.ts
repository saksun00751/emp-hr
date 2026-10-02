"use server";

import { revalidatePath } from "next/cache";
import { decideCorrection, type CorrectionDecision } from "@/lib/attendance-corrections";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface CorrectionActionState { error?: string; notice?: string }

export async function decideCorrectionAction(_previous: CorrectionActionState, form: FormData): Promise<CorrectionActionState> {
  const id = form.get("requestId")?.toString() ?? "";
  const decision = form.get("decision")?.toString() as CorrectionDecision;
  const note = form.get("note")?.toString() ?? null;
  const clockIn = form.get("clockIn")?.toString() ?? "";
  const clockOut = form.get("clockOut")?.toString() ?? "";
  try {
    await decideCorrection(
      await createServerActionSupabaseClient(), id, decision, note,
      decision === "approved" ? { clockIn, clockOut } : null,
    );
    revalidatePath("/admin/attendance-corrections");
    revalidatePath("/admin/attendance");
    return { notice: decision === "approved" ? "อนุมัติและบันทึกเวลาให้พนักงานแล้ว" : "บันทึกการไม่อนุมัติแล้ว" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "บันทึกผลการพิจารณาไม่สำเร็จ" };
  }
}
