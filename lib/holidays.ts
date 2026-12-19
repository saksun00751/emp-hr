import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/** Company holidays. They, like Sundays, cost no leave. Permission resource: `leave`. */

export interface Holiday {
  date: string;
  name: string;
}

/** Holiday dates in a range, for day counting. Service role: also used on behalf of Employees. */
export async function holidayDates(from: string, to: string): Promise<Set<string>> {
  const db = createServiceRoleSupabaseClient();
  const { data, error } = await db.from("holidays").select("date").gte("date", from).lte("date", to);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => row.date as string));
}

export async function listHolidays(supabase: SupabaseClient, year: number): Promise<Holiday[]> {
  await requirePermission(supabase, "leave", "read");
  const { data, error } = await supabase
    .from("holidays")
    .select("date, name")
    .gte("date", `${year}-01-01`)
    .lte("date", `${year}-12-31`)
    .order("date");
  if (error) throw new Error(error.message);
  return data ?? [];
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
