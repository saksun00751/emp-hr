"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { decideSupply, type SupplyDecision } from "@/lib/supplies";

export interface SupplyActionState { error?: string; notice?: string }

export async function decideSupplyAction(_previous: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  const id = form.get("requestId")?.toString() ?? "";
  const decision = form.get("decision")?.toString() as SupplyDecision;
  const note = form.get("note")?.toString() ?? null;
  try {
    await decideSupply(await createServerActionSupabaseClient(), id, decision, note);
    revalidatePath("/admin/supplies");
    return { notice: decision === "approved" ? "อนุมัติคำขอเบิกของแล้ว" : "บันทึกการไม่อนุมัติแล้ว" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "บันทึกผลการพิจารณาไม่สำเร็จ" };
  }
}
