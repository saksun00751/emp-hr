"use server";

import { revalidatePath } from "next/cache";
import { addHoliday, importHolidays, removeHoliday, setHolidayActive } from "@/lib/holidays";
import { bangkokToday } from "@/lib/leave-quota";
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

export async function setHolidayActiveAction(_prev: HolidayActionState, formData: FormData): Promise<HolidayActionState> {
  const supabase = await createServerActionSupabaseClient();
  const isActive = formData.get("isActive") === "true";
  try {
    await setHolidayActive(supabase, String(formData.get("date") ?? ""), isActive);
    revalidatePath("/admin/leave/holidays");
    return { notice: isActive ? "เปิดเป็นวันหยุดแล้ว" : "ปิดวันหยุดแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถเปลี่ยนสถานะวันหยุดได้" };
  }
}

export async function importHolidaysAction(_prev: HolidayActionState, formData: FormData): Promise<HolidayActionState> {
  const supabase = await createServerActionSupabaseClient();
  const year = Number(formData.get("year"));
  // The same years the page can show.
  const currentYear = Number(bangkokToday().slice(0, 4));
  if (![currentYear - 1, currentYear, currentYear + 1].includes(year)) return { error: "ปีไม่ถูกต้อง" };
  try {
    const { added, skipped } = await importHolidays(supabase, year);
    revalidatePath("/admin/leave/holidays");
    return { notice: `เพิ่ม ${added} วัน (มีอยู่แล้ว ${skipped} วัน) เปิดสวิตช์วันที่บริษัทหยุด` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถดึงวันหยุดได้" };
  }
}
