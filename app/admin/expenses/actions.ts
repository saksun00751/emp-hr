"use server";

import { revalidatePath } from "next/cache";
import { decideExpense, type ExpenseDecision } from "@/lib/expenses";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Action behind /admin/expenses — a thin wrapper around lib/expenses.ts. */

export interface ExpenseActionState {
  error?: string;
  notice?: string;
}

export async function decideExpenseAction(_prev: ExpenseActionState, formData: FormData): Promise<ExpenseActionState> {
  const id = formData.get("claimId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสรายการเบิก" };
  const decision = formData.get("decision")?.toString() as ExpenseDecision;

  const supabase = await createServerActionSupabaseClient();
  try {
    await decideExpense(supabase, id, decision, formData.get("note")?.toString() ?? null);
    revalidatePath("/admin/expenses");
    return { notice: decision === "approved" ? "อนุมัติรายการเบิกเรียบร้อยแล้ว" : "บันทึกการไม่อนุมัติเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถบันทึกผลการพิจารณาได้" };
  }
}
