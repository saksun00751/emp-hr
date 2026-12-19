import type { SupabaseClient } from "@supabase/supabase-js";
import { asOfForYear, bangkokToday, carriedDays, RULES_FROM_YEAR, serviceYears, tierDays } from "./leave-quota";
import { listEligibleEmployees, MAX_BALANCE_DAYS } from "./leave-types";
import { requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

const PAGE_SIZE = 1000;

/** PostgREST caps a response at 1000 rows; people x leave types passes that quickly. */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}

/**
 * Writes `entitled_days` and `carried_days` for every year from RULES_FROM_YEAR
 * to `year`, in order, so carry-over always reads an up-to-date previous year.
 * Never touches `used_days` / `adjusted_days`.
 */
export async function refreshBalances(year: number, personIds?: string[]): Promise<void> {
  if (year < RULES_FROM_YEAR) return;
  const db = createServiceRoleSupabaseClient();
  const employees = (await listEligibleEmployees()).filter((e) => !personIds || personIds.includes(e.personId));
  if (employees.length === 0) return;

  const types = await db
    .from("leave_types")
    .select("id, carry_over_max_days, leave_type_tiers ( min_years, days )")
    .eq("is_active", true);
  if (types.error) throw new Error(types.error.message);

  const today = bangkokToday();

  for (let y = RULES_FROM_YEAR; y <= year; y++) {
    const previous = await fetchAll((from, to) => {
      let query = db.from("leave_balances").select("person_id, leave_type_id, remaining_days").eq("year", y - 1);
      // Only filter by id for a few people: a long id list overflows the request URL.
      if (personIds) query = query.in("person_id", personIds);
      return query.order("id").range(from, to);
    });
    const left = new Map(previous.map((r) => [`${r.person_id}|${r.leave_type_id}`, Number(r.remaining_days)]));

    const rows = employees.flatMap((employee) =>
      (types.data ?? []).map((type) => {
        const tiers = (type.leave_type_tiers ?? []).map((t) => ({ minYears: t.min_years, days: Number(t.days) }));
        return {
          person_id: employee.personId,
          leave_type_id: type.id,
          year: y,
          entitled_days: tierDays(tiers, serviceYears(employee.startDate, asOfForYear(y, today))),
          carried_days: carriedDays(
            left.get(`${employee.personId}|${type.id}`) ?? null,
            Number(type.carry_over_max_days)
          ),
          updated_at: new Date().toISOString(),
        };
      })
    );
    if (rows.length === 0) return;
    const { error } = await db.from("leave_balances").upsert(rows, { onConflict: "person_id,leave_type_id,year" });
    if (error) throw new Error(error.message);
  }
}

export interface YearBalance {
  leaveTypeId: string;
  entitledDays: number;
  carriedDays: number;
  adjustedDays: number;
  usedDays: number;
  remainingDays: number;
  note: string | null;
}

export interface EmployeeYearBalances {
  personId: string;
  personName: string;
  position: string | null;
  departmentName: string | null;
  startDate: string;
  balances: YearBalance[];
}

export async function listYearBalances(supabase: SupabaseClient, year: number): Promise<EmployeeYearBalances[]> {
  await requirePermission(supabase, "leave", "read");
  await refreshBalances(year);

  const [employees, rows] = await Promise.all([
    listEligibleEmployees(),
    fetchAll((from, to) =>
      supabase
        .from("leave_balances")
        .select("person_id, leave_type_id, entitled_days, carried_days, adjusted_days, used_days, remaining_days, adjustment_note")
        .eq("year", year)
        .order("id")
        .range(from, to)
    ),
  ]);

  return employees.map((employee) => ({
    ...employee,
    balances: rows
      .filter((r) => r.person_id === employee.personId)
      .map((r) => ({
        leaveTypeId: r.leave_type_id,
        entitledDays: Number(r.entitled_days),
        carriedDays: Number(r.carried_days),
        adjustedDays: Number(r.adjusted_days),
        usedDays: Number(r.used_days),
        remainingDays: Number(r.remaining_days),
        note: r.adjustment_note,
      })),
  }));
}

export async function adjustBalance(
  supabase: SupabaseClient,
  input: { personId: string; leaveTypeId: string; year: number; adjustedDays: number; note: string }
): Promise<void> {
  await requirePermission(supabase, "leave", "update");
  const { adjustedDays } = input;
  if (!Number.isFinite(adjustedDays) || Math.abs(adjustedDays) > MAX_BALANCE_DAYS || !Number.isInteger(adjustedDays * 2)) {
    throw new Error("จำนวนวันที่ปรับต้องเป็นทีละครึ่งวัน และไม่เกิน 366");
  }
  const note = input.note.trim();
  if (!note) throw new Error("กรุณาระบุเหตุผลที่ปรับ");

  await refreshBalances(input.year, [input.personId]);
  const db = createServiceRoleSupabaseClient();
  const { error } = await db.from("leave_balances").upsert(
    {
      person_id: input.personId,
      leave_type_id: input.leaveTypeId,
      year: input.year,
      adjusted_days: adjustedDays,
      adjustment_note: note,
      ...(input.year < RULES_FROM_YEAR ? { is_manual: true } : {}),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "person_id,leave_type_id,year" }
  );
  if (error) throw new Error(error.message);
}
