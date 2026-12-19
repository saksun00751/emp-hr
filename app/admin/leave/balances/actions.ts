"use server";

import { revalidatePath } from "next/cache";
import { adjustBalance } from "@/lib/leave-balances";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface BalanceActionState {
  error?: string;
  notice?: string;
}

export async function adjustBalanceAction(_prev: BalanceActionState, formData: FormData): Promise<BalanceActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await adjustBalance(supabase, {
      personId: String(formData.get("personId") ?? ""),
      leaveTypeId: String(formData.get("leaveTypeId") ?? ""),
      year: Number(formData.get("year")),
      adjustedDays: Number(String(formData.get("adjustedDays") ?? "").trim() || NaN),
      note: String(formData.get("note") ?? ""),
    });
    revalidatePath("/admin/leave/balances");
    return { notice: "ปรับโควตาแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถปรับโควตาได้" };
  }
}
