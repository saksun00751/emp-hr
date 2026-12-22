"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { adminIssueSupply, decideSupply, type SupplyDecision } from "@/lib/supplies";
import { parseLines } from "@/lib/supply-input";

export interface SupplyActionState { error?: string; notice?: string }

const fail = (error: unknown, fallback: string): SupplyActionState => ({ error: error instanceof Error ? error.message : fallback });

/** Approved quantities arrive as form fields named `qty:<itemId>`. */
function approvedLines(form: FormData) {
  const raw = [...form.entries()]
    .filter(([key]) => key.startsWith("qty:"))
    .map(([key, value]) => ({ item_id: key.slice(4), qty: value.toString() }));
  return raw.length ? parseLines(raw, { min: 0 }) : null;
}

export async function decideSupplyAction(_previous: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  const id = form.get("requestId")?.toString() ?? "";
  const decision = form.get("decision")?.toString() as SupplyDecision;
  const note = form.get("note")?.toString() ?? null;
  try {
    await decideSupply(await createServerActionSupabaseClient(), id, decision, note, decision === "approved" ? approvedLines(form) : null);
    revalidatePath("/admin/supplies");
    revalidatePath("/admin/supplies/stock");
    return { notice: decision === "approved" ? "อนุมัติคำขอเบิกของแล้ว" : "บันทึกการไม่อนุมัติแล้ว" };
  } catch (error) {
    return fail(error, "บันทึกผลการพิจารณาไม่สำเร็จ");
  }
}

export async function issueSupplyAction(_previous: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  try {
    const lines = parseLines(JSON.parse(form.get("lines")?.toString() || "[]"));
    await adminIssueSupply(
      await createServerActionSupabaseClient(),
      form.get("personId")?.toString() ?? "",
      lines,
      form.get("reason")?.toString() ?? "",
    );
    revalidatePath("/admin/supplies");
    revalidatePath("/admin/supplies/stock");
    return { notice: "เบิกของให้พนักงานแล้ว" };
  } catch (error) {
    return fail(error, "เบิกของไม่สำเร็จ");
  }
}
