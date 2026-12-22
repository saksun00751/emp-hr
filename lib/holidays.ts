import type { SupabaseClient } from "@supabase/supabase-js";
import { parseThaiHolidays } from "./holiday-ics";
import { requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/** Company holidays. Those switched on, like Sundays, cost no leave. Permission resource: `leave`. */

/** Google's public "Holidays in Thailand" calendar, in Thai. */
const GOOGLE_CALENDAR_URL =
  "https://calendar.google.com/calendar/ical/th.th%23holiday%40group.v.calendar.google.com/public/basic.ics";

export interface Holiday {
  date: string;
  name: string;
}

export interface AdminHoliday extends Holiday {
  isActive: boolean;
}

/** Switched-on holiday dates in a range, for day counting. Service role: also used on behalf of Employees. */
export async function holidayDates(from: string, to: string): Promise<Set<string>> {
  const db = createServiceRoleSupabaseClient();
  const { data, error } = await db.from("holidays").select("date").eq("is_active", true).gte("date", from).lte("date", to);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => row.date as string));
}

export async function listHolidays(supabase: SupabaseClient, year: number): Promise<AdminHoliday[]> {
  await requirePermission(supabase, "leave", "read");
  const { data, error } = await supabase
    .from("holidays")
    .select("date, name, is_active")
    .gte("date", `${year}-01-01`)
    .lte("date", `${year}-12-31`)
    .order("date");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ date: row.date, name: row.name, isActive: row.is_active }));
}

export async function addHoliday(supabase: SupabaseClient, input: Holiday): Promise<void> {
  await requirePermission(supabase, "leave", "update");
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อวันหยุด");
  const parsed = new Date(`${input.date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input.date) {
    throw new Error("กรุณาเลือกวันที่");
  }
  const { error } = await createServiceRoleSupabaseClient().from("holidays").insert({ date: input.date, name });
  if (error) throw new Error(error.code === "23505" ? "มีวันหยุดในวันนี้แล้ว" : error.message);
}

export async function removeHoliday(supabase: SupabaseClient, date: string): Promise<void> {
  await requirePermission(supabase, "leave", "update");
  const { error } = await createServiceRoleSupabaseClient().from("holidays").delete().eq("date", date);
  if (error) throw new Error(error.message);
}

export async function setHolidayActive(supabase: SupabaseClient, date: string, isActive: boolean): Promise<void> {
  await requirePermission(supabase, "leave", "update");
  const { error } = await createServiceRoleSupabaseClient().from("holidays").update({ is_active: isActive }).eq("date", date);
  if (error) throw new Error(error.message);
}

/**
 * Adds the year's public holidays from Google's calendar, switched off for an admin to choose.
 * Dates already listed keep their name and switch.
 */
export async function importHolidays(supabase: SupabaseClient, year: number): Promise<{ added: number; skipped: number }> {
  await requirePermission(supabase, "leave", "update");
  let ics: string;
  try {
    const response = await fetch(GOOGLE_CALENDAR_URL, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    ics = await response.text();
  } catch {
    throw new Error("ดึงปฏิทินวันหยุดจาก Google ไม่สำเร็จ กรุณาลองใหม่");
  }

  const found = parseThaiHolidays(ics, year);
  if (found.length === 0) throw new Error(`ปฏิทิน Google ยังไม่มีวันหยุดของปี ${year}`);

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("holidays")
    .upsert(found.map((holiday) => ({ ...holiday, is_active: false })), { onConflict: "date", ignoreDuplicates: true })
    .select("date");
  if (error) throw new Error(error.message);
  const added = data?.length ?? 0;
  return { added, skipped: found.length - added };
}
