import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin management of Leave Types and Leave Balances (the settings side of
 * lib/leave.ts, which covers the Employee App and request approval).
 *
 * Same two-layer pattern as lib/worksites.ts on the existing `leave`
 * permission-matrix resource: `requireCan` here first, then writes go
 * through the service-role client (SELECT-visibility-on-RETURNING reason
 * documented in lib/employees.ts). Balances are Admin-set with no
 * auto-accrual (see the add_leave migration header) — an Employee with no
 * balance row for a Leave Type cannot submit a request of that type, so
 * this is where HR grants quota.
 *
 * Permission mapping:
 * - Leave Type create → `leave:create`
 * - rename / reactivate / set balances → `leave:update`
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
  /** Number of Employees holding a balance row for this type. */
  balanceCount: number;
}

export interface LeaveTypeBalanceRow {
  personId: string;
  personName: string;
  position: string | null;
  /** `null` = no balance row yet (the Employee cannot request this type). */
  remainingDays: number | null;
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

/** Every Leave Type, active first, with how many Employees hold a balance. Requires `leave:read`. */
export async function listAllLeaveTypes(supabase: SupabaseClient): Promise<AdminLeaveType[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("leave_types")
    .select("id, name, is_active, leave_balances ( count )")
    .order("is_active", { ascending: false })
    .order("name", { ascending: true });

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const counts = row.leave_balances as { count: number }[] | null;
    return {
      id: row.id,
      name: row.name,
      isActive: row.is_active,
      balanceCount: counts?.[0]?.count ?? 0,
    };
  });
}

/** Employments that can use the Employee App (and so can take leave). */
const ELIGIBLE_STATUSES = ["probation", "active"];

async function listEligibleEmployees(): Promise<{ personId: string; personName: string; position: string | null }[]> {
  // Service role: an Admin with `leave:read` may not hold `employees:read`,
  // but still needs names to manage quota. Only id/name/position are read.
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("employments")
    .select("person_id, position, status, people!inner ( first_name, last_name, anonymized_at )")
    .in("status", ELIGIBLE_STATUSES)
    .is("people.anonymized_at", null);

  if (error) throw new Error(error.message);

  // Leave quota belongs to the Person, but the query returns one row per
  // employment. A Person with several eligible employments (e.g. an overlapping
  // rehire) must appear once: otherwise counts double and a bulk upsert sends the
  // same (person, leave type) key twice.
  const byPerson = new Map<string, { personId: string; personName: string; position: string | null }>();
  for (const row of data ?? []) {
    const personId = row.person_id as string;
    if (byPerson.has(personId)) continue;
    const person = Array.isArray(row.people) ? row.people[0] : row.people;
    byPerson.set(personId, {
      personId,
      personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
      position: (row.position as string | null) ?? null,
    });
  }
  return [...byPerson.values()].sort((a, b) => a.personName.localeCompare(b.personName, "th"));
}

/** How many Employees can take leave (probation/active). Requires `leave:read`. */
export async function countEligibleEmployees(supabase: SupabaseClient): Promise<number> {
  await requireCan(supabase, "read");
  return (await listEligibleEmployees()).length;
}

/**
 * Every eligible Employee with their balance for one Leave Type (null when
 * they have none). Requires `leave:read`.
 */
export async function listLeaveTypeBalances(
  supabase: SupabaseClient,
  leaveTypeId: string
): Promise<LeaveTypeBalanceRow[]> {
  await requireCan(supabase, "read");

  const [employees, balances] = await Promise.all([
    listEligibleEmployees(),
    supabase.from("leave_balances").select("person_id, remaining_days").eq("leave_type_id", leaveTypeId),
  ]);
  if (balances.error) throw new Error(balances.error.message);

  const byPerson = new Map((balances.data ?? []).map((b) => [b.person_id as string, Number(b.remaining_days)]));
  return employees.map((e) => ({ ...e, remainingDays: byPerson.has(e.personId) ? byPerson.get(e.personId)! : null }));
}

export interface CreateLeaveTypeInput {
  name: string;
  /** When set, every eligible Employee immediately gets this many days. */
  defaultDays?: number | null;
}

/** Creates a Leave Type. Requires `leave:create` (and `leave:update` when granting default days). */
export async function createLeaveType(
  supabase: SupabaseClient,
  input: CreateLeaveTypeInput
): Promise<AdminLeaveType> {
  await requireCan(supabase, "create");
  const name = normalizeLeaveTypeName(input.name);
  const defaultDays = input.defaultDays == null ? null : parseBalanceDays(input.defaultDays);
  if (defaultDays != null) await requireCan(supabase, "update");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole.from("leave_types").insert({ name }).select("id, name, is_active").single();
  if (error || !data) throw error ? duplicateNameError(error) : new Error("ไม่สามารถเพิ่มประเภทการลาได้");

  let balanceCount = 0;
  if (defaultDays != null) {
    balanceCount = await upsertBalancesForAll(data.id, defaultDays, true);
  }
  return { id: data.id, name: data.name, isActive: data.is_active, balanceCount };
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

/** Sets individual balances (`personId → days`) for one Leave Type. Requires `leave:update`. */
export async function setBalances(
  supabase: SupabaseClient,
  leaveTypeId: string,
  entries: { personId: string; days: number }[]
): Promise<number> {
  await requireCan(supabase, "update");
  if (entries.length === 0) return 0;
  const rows = entries.map((e) => ({
    person_id: e.personId,
    leave_type_id: leaveTypeId,
    remaining_days: parseBalanceDays(e.days),
    updated_at: new Date().toISOString(),
  }));

  const serviceRole = createServiceRoleSupabaseClient();
  const { error } = await serviceRole.from("leave_balances").upsert(rows, { onConflict: "person_id,leave_type_id" });
  if (error) throw new Error(error.message);
  return rows.length;
}

/**
 * Gives every eligible Employee `days` for one Leave Type. With
 * `overwrite = false` only Employees without a balance row are filled in.
 * Requires `leave:update`. Returns how many balances were written.
 */
export async function setBalanceForAll(
  supabase: SupabaseClient,
  leaveTypeId: string,
  days: number,
  overwrite: boolean
): Promise<number> {
  await requireCan(supabase, "update");
  return upsertBalancesForAll(leaveTypeId, parseBalanceDays(days), overwrite);
}

async function upsertBalancesForAll(leaveTypeId: string, days: number, overwrite: boolean): Promise<number> {
  const serviceRole = createServiceRoleSupabaseClient();
  const employees = await listEligibleEmployees();
  let targets = employees.map((e) => e.personId);

  if (!overwrite) {
    const { data, error } = await serviceRole.from("leave_balances").select("person_id").eq("leave_type_id", leaveTypeId);
    if (error) throw new Error(error.message);
    const has = new Set((data ?? []).map((r) => r.person_id as string));
    targets = targets.filter((id) => !has.has(id));
  }
  if (targets.length === 0) return 0;

  const now = new Date().toISOString();
  const { error } = await serviceRole.from("leave_balances").upsert(
    targets.map((personId) => ({ person_id: personId, leave_type_id: leaveTypeId, remaining_days: days, updated_at: now })),
    { onConflict: "person_id,leave_type_id" }
  );
  if (error) throw new Error(error.message);
  return targets.length;
}
