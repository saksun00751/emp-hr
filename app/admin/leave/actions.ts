"use server";

import { revalidatePath } from "next/cache";
import { decide, type LeaveDecision } from "@/lib/leave";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/leave approval UI — thin wrappers
 * around lib/leave.ts, same precedent as app/admin/worksites/actions.ts.
 */

export interface LeaveActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function decideLeaveRequestAction(
  _prevState: LeaveActionState,
  formData: FormData
): Promise<LeaveActionState> {
  const requestId = formData.get("requestId")?.toString() ?? "";
  const decision = formData.get("decision")?.toString() as LeaveDecision;
  const note = formData.get("note")?.toString().trim() || null;

  if (!requestId || (decision !== "approved" && decision !== "rejected")) {
    return { error: "ข้อมูลไม่ครบถ้วน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await decide(supabase, requestId, decision, note);
    revalidatePath("/admin/leave");
    return {
      notice: decision === "approved" ? "อนุมัติคำขอลาเรียบร้อยแล้ว" : "ปฏิเสธคำขอลาเรียบร้อยแล้ว",
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถดำเนินการคำขอลาได้") };
  }
}
