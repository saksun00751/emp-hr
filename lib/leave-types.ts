import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeaveTier } from "./leave-quota";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin management of Leave Types and their entitlement rules (the settings side
 * of lib/leave.ts). Balances per year live in lib/leave-balances.ts.
 *
 * Same two-layer pattern as lib/worksites.ts on the existing `leave`
 * permission-matrix resource: `requireCan` here first, then writes go
 * through the service-role client (SELECT-visibility-on-RETURNING reason
 * documented in lib/employees.ts).
 *
 * Permission mapping:
 * - Leave Type create → `leave:create`
 * - rename / reactivate / set entitlement rules → `leave:update`
 * - deactivate → `leave:delete` (a Leave Type is never hard-deleted —
 *   requests and balances reference it with `on delete restrict`)
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "leave", action);
}

export const MAX_BALANCE_DAYS = 366;

export interface AdminLeaveType {
  id: string;
  name: string;
  isActive: boolean;
  carryOverMaxDays: number;
  /** Service-year tiers, lowest first. Empty = no entitlement. */
  tiers: LeaveTier[];
}

/** Trimmed, non-empty Leave Type name. */
export function normalizeLeaveTypeName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("กรุณากรอกชื่อประเภทการลา");
  if (name.length > 100) throw new Error("ชื่อประเภทการลายาวเกินไป (ไม่เกิน 100 ตัวอักษร)");
  return name;
}

/**
 * Parses an Admin-entered day count: 0–366 in half-day steps
 * (half-day leave is the smallest unit the business uses).
 */
export function parseBalanceDays(raw: string | number): number {
  const value = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (typeof raw === "string" && raw.trim() === "") throw new Error("กรุณากรอกจำนวนวัน");
  if (!Number.isFinite(value)) throw new Error("จำนวนวันต้องเป็นตัวเลข");
  if (value < 0 || value > MAX_BALANCE_DAYS) throw new Error(`จำนวนวันต้องอยู่ระหว่าง 0-${MAX_BALANCE_DAYS}`);
  if (Math.round(value * 2) !== value * 2) throw new Error("จำนวนวันต้องเป็นทีละครึ่งวัน (เช่น 1, 1.5, 2)");
  return value;
}

function duplicateNameError(error: { code?: string; message: string }): Error {
  return error.code === "23505" ? new Error("มีประเภทการลาชื่อนี้อยู่แล้ว") : new Error(error.message);
}

/** Every Leave Type, active first, with its entitlement rules. Requires `leave:read`. */
export async function listAllLeaveTypes(supabase: SupabaseClient): Promise<AdminLeaveType[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("leave_types")
    .select("id, name, is_active, carry_over_max_days, leave_type_tiers ( min_years, days )")
    .order("is_active", { ascending: false })
    .order("name", { ascending: true });

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    isActive: row.is_active,
    carryOverMaxDays: Number(row.carry_over_max_days),
    tiers: (row.leave_type_tiers ?? [])
      .map((t) => ({ minYears: t.min_years, days: Number(t.days) }))
      .sort((a, b) => a.minYears - b.minYears),
  }));
}

/** Employments that can use the Employee App (and so can take leave). */
const ELIGIBLE_STATUSES = ["probation", "active"];

export interface EligibleEmployee {
  personId: string;
  personName: string;
  position: string | null;
  departmentName: string | null;
  /** Start date of the current (latest eligible) employment. */
  startDate: string;
}

export async function listEligibleEmployees(): Promise<EligibleEmployee[]> {
  // Service role: an Admin with `leave:read` may not hold `employees:read`,
  // but still needs names to manage quota. Only id/name/position are read.
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("employments")
    .select("person_id, position, status, start_date, departments ( name ), people!inner ( first_name, last_name, anonymized_at )")
    .in("status", ELIGIBLE_STATUSES)
    .is("people.anonymized_at", null)
    .order("start_date", { ascending: false });

  if (error) throw new Error(error.message);

  // Leave quota belongs to the Person, but the query returns one row per
  // employment. A Person with several eligible employments (e.g. an overlapping
  // rehire) must appear once, as the latest one: otherwise counts double and a
  // bulk upsert sends the same (person, leave type) key twice.
  const byPerson = new Map<string, EligibleEmployee>();
  for (const row of data ?? []) {
    const personId = row.person_id as string;
    if (byPerson.has(personId)) continue;
    const person = Array.isArray(row.people) ? row.people[0] : row.people;
    const department = Array.isArray(row.departments) ? row.departments[0] : row.departments;
    byPerson.set(personId, {
      personId,
      personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
      position: (row.position as string | null) ?? null,
      startDate: row.start_date as string,
      departmentName: department?.name ?? null,
    });
  }
  return [...byPerson.values()].sort((a, b) => a.personName.localeCompare(b.personName, "th"));
}

/** How many Employees can take leave (probation/active). Requires `leave:read`. */
export async function countEligibleEmployees(supabase: SupabaseClient): Promise<number> {
  await requireCan(supabase, "read");
  return (await listEligibleEmployees()).length;
}

/** Creates a Leave Type. Requires `leave:create`. Entitlement tiers are set separately. */
export async function createLeaveType(supabase: SupabaseClient, input: { name: string }): Promise<AdminLeaveType> {
  await requireCan(supabase, "create");
  const name = normalizeLeaveTypeName(input.name);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole.from("leave_types").insert({ name }).select("id, name, is_active").single();
  if (error || !data) throw error ? duplicateNameError(error) : new Error("ไม่สามารถเพิ่มประเภทการลาได้");
  return { id: data.id, name: data.name, isActive: data.is_active, carryOverMaxDays: 0, tiers: [] };
}

/** Renames a Leave Type. Requires `leave:update`. */
export async function renameLeaveType(supabase: SupabaseClient, id: string, rawName: string): Promise<void> {
  await requireCan(supabase, "update");
  const name = normalizeLeaveTypeName(rawName);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("leave_types")
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw duplicateNameError(error);
  if (!data) throw new Error("ไม่พบประเภทการลานี้");
}

/**
 * Deactivating hides the type from the Employee App (existing requests and
 * balances are kept). Requires `leave:delete` to deactivate, `leave:update`
 * to reactivate.
 */
export async function setLeaveTypeActive(supabase: SupabaseClient, id: string, isActive: boolean): Promise<void> {
  await requireCan(supabase, isActive ? "update" : "delete");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("leave_types")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบประเภทการลานี้");
}

export async function saveLeaveTypeRules(
  supabase: SupabaseClient,
  leaveTypeId: string,
  rules: { tiers: LeaveTier[]; carryOverMaxDays: number }
): Promise<void> {
  await requireCan(supabase, "update");
  const cap = parseBalanceDays(rules.carryOverMaxDays);
  const seen = new Set<number>();
  const rows = rules.tiers.map((tier) => {
    if (!Number.isInteger(tier.minYears) || tier.minYears < 0) throw new Error("อายุงานต้องเป็นจำนวนปีเต็ม ตั้งแต่ 0");
    if (seen.has(tier.minYears)) throw new Error("มีขั้นอายุงานซ้ำกัน");
    seen.add(tier.minYears);
    return { leave_type_id: leaveTypeId, min_years: tier.minYears, days: parseBalanceDays(tier.days) };
  });

  const serviceRole = createServiceRoleSupabaseClient();
  // Write the new tiers before removing old ones: a failure part-way must never
  // leave the type with no tiers, which the next refresh would read as 0 days.
  if (rows.length > 0) {
    const saved = await serviceRole.from("leave_type_tiers").upsert(rows, { onConflict: "leave_type_id,min_years" });
    if (saved.error) throw new Error(saved.error.message);
  }
  let stale = serviceRole.from("leave_type_tiers").delete().eq("leave_type_id", leaveTypeId);
  if (rows.length > 0) stale = stale.not("min_years", "in", `(${rows.map((r) => r.min_years).join(",")})`);
  const removed = await stale;
  if (removed.error) throw new Error(removed.error.message);
  const updated = await serviceRole
    .from("leave_types")
    .update({ carry_over_max_days: cap, updated_at: new Date().toISOString() })
    .eq("id", leaveTypeId);
  if (updated.error) throw new Error(updated.error.message);
}
