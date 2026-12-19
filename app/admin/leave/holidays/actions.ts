"use server";

import { revalidatePath } from "next/cache";
import { addHoliday, removeHoliday } from "@/lib/holidays";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface HolidayActionState {
  error?: string;
  notice?: string;
}

export async function addHolidayAction(_prev: HolidayActionState, formData: FormData): Promise<HolidayActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await addHoliday(supabase, { date: String(formData.get("date") ?? ""), name: String(formData.get("name") ?? "") });
    revalidatePath("/admin/leave/holidays");
    return { notice: "เพิ่มวันหยุดแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถเพิ่มวันหยุดได้" };
  }
}

export async function removeHolidayAction(_prev: HolidayActionState, formData: FormData): Promise<HolidayActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await removeHoliday(supabase, String(formData.get("date") ?? ""));
    revalidatePath("/admin/leave/holidays");
    return { notice: "ลบวันหยุดแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถลบวันหยุดได้" };
  }
}
