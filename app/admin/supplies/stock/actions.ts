"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { adjustStock, receiveStock } from "@/lib/supply-catalog";
import type { SupplyActionState } from "../actions";

export async function stockAction(_previous: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  const itemId = form.get("itemId")?.toString() ?? "";
  const mode = form.get("mode")?.toString();
  const qty = form.get("qty")?.toString() ?? "";
  const note = form.get("note")?.toString() ?? null;
  try {
    const supabase = await createServerActionSupabaseClient();
    if (mode === "receive") await receiveStock(supabase, itemId, qty, note);
    else await adjustStock(supabase, itemId, qty, note);
    revalidatePath("/admin/supplies/stock");
    revalidatePath("/admin/supplies");
    return { notice: mode === "receive" ? "บันทึกการรับเข้าแล้ว" : "ปรับยอดสต็อกแล้ว" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "บันทึกไม่สำเร็จ" };
  }
}
