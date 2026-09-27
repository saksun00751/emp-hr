import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin management of Expense Categories (หมวดค่าใช้จ่าย). Same two-layer pattern as
 * lib/leave-types.ts on the `expenses` permission-matrix resource: `requireCan`
 * first, then writes go through the service-role client.
 *
 * Permission mapping:
 * - create → `expenses:create`
 * - edit / reorder / activate / deactivate → `expenses:update`
 * - delete → `expenses:delete`; refused while any Expense Claim uses the category
 *   (deactivate it instead — requests keep their history).
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "expenses", action);
}

export interface AdminExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  /** How many Expense Claims use this type. */
  claimCount: number;
}

export interface ExpenseCategoryInput {
  name: string;
  sortOrder?: number | string | null;
}

/** Trimmed, non-empty Expense Category name. */
export function normalizeExpenseCategoryName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("กรุณากรอกชื่อหมวดค่าใช้จ่าย");
  if (name.length > 100) throw new Error("ชื่อหมวดค่าใช้จ่ายยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");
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
  return error.code === "23505" ? new Error("มีหมวดค่าใช้จ่ายชื่อนี้อยู่แล้ว") : new Error(error.message);
}

/** Every Expense Category, ordered by sort order then name. Requires `expenses:read`. */
export async function listAllExpenseCategories(supabase: SupabaseClient): Promise<AdminExpenseCategory[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("expense_categories")
    .select("id, name, is_active, sort_order, expense_claims ( count )")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const counts = row.expense_claims as { count: number }[] | null;
    return {
      id: row.id,
      name: row.name,
      isActive: row.is_active,
      sortOrder: row.sort_order,
      claimCount: counts?.[0]?.count ?? 0,
    };
  });
}

/** Creates a Expense Category (appended after the current last one unless a sort order is given). Requires `expenses:create`. */
export async function createExpenseCategory(supabase: SupabaseClient, input: ExpenseCategoryInput): Promise<AdminExpenseCategory> {
  await requireCan(supabase, "create");
  const name = normalizeExpenseCategoryName(input.name);
  const serviceRole = createServiceRoleSupabaseClient();

  let sortOrder = parseSortOrder(input.sortOrder);
  if (sortOrder == null) {
    const { data } = await serviceRole
      .from("expense_categories")
      .select("sort_order")
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    sortOrder = Math.min(9999, (data?.sort_order ?? 0) + 10);
  }

  const { data, error } = await serviceRole
    .from("expense_categories")
    .insert({ name, sort_order: sortOrder })
    .select("id, name, is_active, sort_order")
    .single();
  if (error || !data) throw error ? duplicateNameError(error) : new Error("ไม่สามารถเพิ่มหมวดค่าใช้จ่ายได้");

  return {
    id: data.id,
    name: data.name,
    isActive: data.is_active,
    sortOrder: data.sort_order,
    claimCount: 0,
  };
}

/** Edits name and (when given) sort order. Requires `expenses:update`. */
export async function updateExpenseCategory(supabase: SupabaseClient, id: string, input: ExpenseCategoryInput): Promise<void> {
  await requireCan(supabase, "update");
  const name = normalizeExpenseCategoryName(input.name);
  const sortOrder = parseSortOrder(input.sortOrder);

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_categories")
    .update({
      name,
      ...(sortOrder == null ? {} : { sort_order: sortOrder }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw duplicateNameError(error);
  if (!data) throw new Error("ไม่พบหมวดค่าใช้จ่ายนี้");
}

/** Hides (or re-shows) the type in the Employee App; existing requests are kept. Requires `expenses:update`. */
export async function setExpenseCategoryActive(supabase: SupabaseClient, id: string, isActive: boolean): Promise<void> {
  await requireCan(supabase, "update");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_categories")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบหมวดค่าใช้จ่ายนี้");
}

/** Deletes a Expense Category nobody has used. Requires `expenses:delete`. */
export async function deleteExpenseCategory(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_categories")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new Error("มีรายการเบิกใช้ประเภทนี้อยู่ ลบไม่ได้ — ให้ปิดใช้งานแทน");
    }
    throw new Error(error.message);
  }
  if (!data) throw new Error("ไม่พบหมวดค่าใช้จ่ายนี้");
}
