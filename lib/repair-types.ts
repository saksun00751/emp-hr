import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin management of Repair Types (ประเภทการซ่อม). Same two-layer pattern as
 * lib/leave-types.ts on the `repairs` permission-matrix resource: `requireCan`
 * first, then writes go through the service-role client.
 *
 * Permission mapping:
 * - create → `repairs:create`
 * - edit / reorder / activate / deactivate → `repairs:update`
 * - delete → `repairs:delete`; refused while any Repair Request uses the type
 *   (deactivate it instead — requests keep their history).
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "repairs", action);
}

export interface AdminRepairType {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  /** How many Repair Requests use this type. */
  requestCount: number;
}

export interface RepairTypeInput {
  name: string;
  sortOrder?: number | string | null;
}

/** Trimmed, non-empty Repair Type name. */
export function normalizeRepairTypeName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("กรุณากรอกชื่อประเภทการซ่อม");
  if (name.length > 100) throw new Error("ชื่อประเภทการซ่อมยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");
  return name;
}

/** Sort order: a whole number 0–9999; blank/null = keep the default. */
export function parseSortOrder(raw: string | number | null | undefined): number | null {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return null;
  const value = typeof raw === "number" ? raw : Number(raw.trim());
  if (!Number.isInteger(value) || value < 0 || value > 9999) throw new Error("ลำดับต้องเป็นจำนวนเต็ม 0-9999");
  return value;
}

function duplicateNameError(error: { code?: string; message: string }): Error {
  return error.code === "23505" ? new Error("มีประเภทการซ่อมชื่อนี้อยู่แล้ว") : new Error(error.message);
}

/** Every Repair Type, ordered by sort order then name. Requires `repairs:read`. */
export async function listAllRepairTypes(supabase: SupabaseClient): Promise<AdminRepairType[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("repair_types")
    .select("id, name, is_active, sort_order, repair_requests ( count )")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const counts = row.repair_requests as { count: number }[] | null;
    return {
      id: row.id,
      name: row.name,
      isActive: row.is_active,
      sortOrder: row.sort_order,
      requestCount: counts?.[0]?.count ?? 0,
    };
  });
}

/** Creates a Repair Type (appended after the current last one unless a sort order is given). Requires `repairs:create`. */
export async function createRepairType(supabase: SupabaseClient, input: RepairTypeInput): Promise<AdminRepairType> {
  await requireCan(supabase, "create");
  const name = normalizeRepairTypeName(input.name);
  const serviceRole = createServiceRoleSupabaseClient();

  let sortOrder = parseSortOrder(input.sortOrder);
  if (sortOrder == null) {
    const { data } = await serviceRole
      .from("repair_types")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    sortOrder = Math.min(9999, (data?.sort_order ?? 0) + 10);
  }

  const { data, error } = await serviceRole
    .from("repair_types")
    .insert({ name, sort_order: sortOrder })
    .select("id, name, is_active, sort_order")
    .single();
  if (error || !data) throw error ? duplicateNameError(error) : new Error("ไม่สามารถเพิ่มประเภทการซ่อมได้");

  return {
    id: data.id,
    name: data.name,
    isActive: data.is_active,
    sortOrder: data.sort_order,
    requestCount: 0,
  };
}

/** Edits name and (when given) sort order. Requires `repairs:update`. */
export async function updateRepairType(supabase: SupabaseClient, id: string, input: RepairTypeInput): Promise<void> {
  await requireCan(supabase, "update");
  const name = normalizeRepairTypeName(input.name);
  const sortOrder = parseSortOrder(input.sortOrder);

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_types")
    .update({
      name,
      ...(sortOrder == null ? {} : { sort_order: sortOrder }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw duplicateNameError(error);
  if (!data) throw new Error("ไม่พบประเภทการซ่อมนี้");
}

/** Hides (or re-shows) the type in the Employee App; existing requests are kept. Requires `repairs:update`. */
export async function setRepairTypeActive(supabase: SupabaseClient, id: string, isActive: boolean): Promise<void> {
  await requireCan(supabase, "update");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_types")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบประเภทการซ่อมนี้");
}

/** Deletes a Repair Type nobody has used. Requires `repairs:delete`. */
export async function deleteRepairType(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_types")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new Error("มีรายการแจ้งซ่อมใช้ประเภทนี้อยู่ ลบไม่ได้ — ให้ปิดใช้งานแทน");
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("ไม่พบประเภทการซ่อมนี้");
}
