"use server";

import { revalidatePath } from "next/cache";
import { decideRepair, type RepairDecision } from "@/lib/repairs";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Action behind /admin/repairs — a thin wrapper around lib/repairs.ts. */

export interface RepairActionState {
  error?: string;
  notice?: string;
}

export async function decideRepairAction(_prev: RepairActionState, formData: FormData): Promise<RepairActionState> {
  const id = formData.get("requestId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสรายการแจ้งซ่อม" };
  const decision = formData.get("decision")?.toString() as RepairDecision;

  const supabase = await createServerActionSupabaseClient();
  try {
    await decideRepair(supabase, id, decision, formData.get("note")?.toString() ?? null);
    revalidatePath("/admin/repairs");
    return { notice: decision === "approved" ? "อนุมัติค่าใช้จ่ายเรียบร้อยแล้ว" : "บันทึกการไม่อนุมัติเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถบันทึกผลการพิจารณาได้" };
  }
}
