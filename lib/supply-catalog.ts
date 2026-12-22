import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError, requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { callSupplyRpc } from "./supply-db";
import { SupplyError } from "./supply-errors";
import { removeSupplyPhoto, signedSupplyPhotoUrls, uploadSupplyPhoto } from "./supply-photos";
import { loadStock, one } from "./supply-lines";
import { classifyStock, type StockStatus } from "./supply-view";

export { PermissionDeniedError };

/**
 * Admin side of the supply catalog and stock (permission resource `supplies`).
 * Same two-layer pattern as lib/repair-types.ts: check the caller's grant, then use the service-role client.
 * Mapping: read = view; create = add catalog entries and receive stock; update = edit, (de)activate, adjust;
 * delete = only entries with no history.
 */
async function actorId(supabase: SupabaseClient, action: Action): Promise<string> {
  const profile = await requirePermission(supabase, "supplies", action);
  if (!profile) throw new PermissionDeniedError("supplies", action);
  return profile.id;
}

const db = () => createServiceRoleSupabaseClient();

export function normalizeName(raw: string, label: string, max: number): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error(`กรุณากรอกชื่อ${label}`);
  if (name.length > max) throw new Error(`ชื่อ${label}ยาวเกินไป (ไม่เกิน ${max} ตัวอักษร)`);
  return name;
}

export function parseWhole(raw: number | string | null | undefined, label: string, min: number, max: number): number {
  const value = typeof raw === "number" ? raw : typeof raw === "string" && /^-?\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label}ต้องเป็นจำนวนเต็ม ${min} ถึง ${max}`);
  return value;
}

const duplicate = (error: { code?: string; message: string }, label: string) =>
  error.code === "23505" ? new Error(`มี${label}ชื่อนี้อยู่แล้ว`) : new Error(error.message);

// ---- Categories and units (identical shape) ----

export type LookupTable = "supply_categories" | "supply_units";
const LOOKUP = {
  supply_categories: { label: "ประเภท", itemColumn: "category_id" },
  supply_units: { label: "หน่วยนับ", itemColumn: "unit_id" },
} as const;

export interface SupplyLookup {
  id: string;
  name: string;
  isActive: boolean;
  /** How many Supply Items use it. */
  itemCount: number;
}

export async function listLookup(supabase: SupabaseClient, table: LookupTable): Promise<SupplyLookup[]> {
  await actorId(supabase, "read");
  const column = LOOKUP[table].itemColumn;
  const [rows, items] = await Promise.all([
    db().from(table).select("id, name, is_active").order("name"),
    db().from("supply_items").select("category_id, unit_id"),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  if (items.error) throw new Error(items.error.message);
  const counts = new Map<string, number>();
  for (const item of (items.data ?? []) as unknown as Record<string, string>[]) counts.set(item[column], (counts.get(item[column]) ?? 0) + 1);
  return ((rows.data ?? []) as unknown as { id: string; name: string; is_active: boolean }[]).map((row) => ({
    id: row.id,
    name: row.name,
    isActive: row.is_active,
    itemCount: counts.get(row.id) ?? 0,
  }));
}

export async function createLookup(supabase: SupabaseClient, table: LookupTable, rawName: string): Promise<SupplyLookup> {
  await actorId(supabase, "create");
  const { label } = LOOKUP[table];
  const { data, error } = await db().from(table).insert({ name: normalizeName(rawName, label, 100) }).select("id, name, is_active").single();
  if (error) throw duplicate(error, label);
  return { id: data.id, name: data.name, isActive: data.is_active, itemCount: 0 };
}

export async function renameLookup(supabase: SupabaseClient, table: LookupTable, id: string, rawName: string): Promise<void> {
  await actorId(supabase, "update");
  const { label } = LOOKUP[table];
  const { error } = await db().from(table).update({ name: normalizeName(rawName, label, 100) }).eq("id", id);
  if (error) throw duplicate(error, label);
}

export async function setLookupActive(supabase: SupabaseClient, table: LookupTable, id: string, active: boolean): Promise<void> {
  await actorId(supabase, "update");
  const { error } = await db().from(table).update({ is_active: active }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteLookup(supabase: SupabaseClient, table: LookupTable, id: string): Promise<void> {
  await actorId(supabase, "delete");
  const { label, itemColumn } = LOOKUP[table];
  // GET + limit rather than a HEAD count: a HEAD response leaves the pooled connection in a state where the next request gets a 502 from the local gateway.
  const { data: used, error } = await db().from("supply_items").select("id").eq(itemColumn, id).limit(1);
  if (error) throw new Error(error.message);
  if (used?.length) throw new Error(`ลบไม่ได้ เพราะมีรายการของใช้${label}นี้อยู่ ให้ปิดใช้งานแทน`);
  const { error: deleteError } = await db().from(table).delete().eq("id", id);
  if (deleteError) throw new Error(deleteError.message);
}

// ---- Items ----

export interface SupplyItemInput {
  name: string;
  categoryId: string;
  unitId: string;
  lowStockThreshold: number | string;
}

export interface AdminSupplyItem {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unitId: string;
  unitName: string;
  lowStockThreshold: number;
  isActive: boolean;
  balance: number;
  /** balance <= threshold (a threshold of 0 flags only an empty shelf). Kept for existing callers. */
  isLow: boolean;
  status: StockStatus;
  /** True once the item has any stock movement; such items can only be deactivated. */
  hasHistory: boolean;
  /** Short-lived signed URL of the item photo, or null. */
  photoUrl: string | null;
}

interface ItemRow {
  id: string;
  name: string;
  category_id: string;
  unit_id: string;
  low_stock_threshold: number;
  is_active: boolean;
  photo_path: string | null;
  supply_categories: { name: string } | { name: string }[] | null;
  supply_units: { name: string } | { name: string }[] | null;
}

/** `filter` keeps only active items that are low / out of stock. */
export async function listItems(supabase: SupabaseClient, options: { filter?: "low" | "out" } = {}): Promise<AdminSupplyItem[]> {
  await actorId(supabase, "read");
  const { data, error } = await db()
    .from("supply_items")
    .select("id, name, category_id, unit_id, low_stock_threshold, is_active, photo_path, supply_categories ( name ), supply_units ( name )")
    .order("name");
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ItemRow[];
  const [stock, photoUrls] = await Promise.all([loadStock(db(), rows.map((row) => row.id)), signedSupplyPhotoUrls(rows.map((row) => row.photo_path))]);
  const items = rows
    .map((row) => {
      const balance = stock.get(row.id)?.balance ?? 0;
      return {
        id: row.id,
        name: row.name,
        categoryId: row.category_id,
        categoryName: one(row.supply_categories)?.name ?? "",
        unitId: row.unit_id,
        unitName: one(row.supply_units)?.name ?? "",
        lowStockThreshold: row.low_stock_threshold,
        isActive: row.is_active,
        balance,
        isLow: balance <= row.low_stock_threshold,
        status: classifyStock(balance, row.low_stock_threshold),
        hasHistory: (stock.get(row.id)?.movementCount ?? 0) > 0,
        photoUrl: row.photo_path ? photoUrls.get(row.photo_path) ?? null : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "th"));
  return options.filter ? items.filter((item) => item.isActive && item.status === options.filter) : items;
}

/** Throws unless each given id exists and is active; a null id is skipped (unchanged on update). */
async function assertActiveLookups(categoryId: string | null, unitId: string | null) {
  const [category, unit] = await Promise.all([
    categoryId ? db().from("supply_categories").select("is_active").eq("id", categoryId).maybeSingle() : null,
    unitId ? db().from("supply_units").select("is_active").eq("id", unitId).maybeSingle() : null,
  ]);
  if (category && !category.data?.is_active) throw new Error("ประเภทที่เลือกถูกปิดใช้งานหรือไม่พบ");
  if (unit && !unit.data?.is_active) throw new Error("หน่วยนับที่เลือกถูกปิดใช้งานหรือไม่พบ");
}

function itemFields(input: SupplyItemInput) {
  const raw = typeof input.lowStockThreshold === "string" && input.lowStockThreshold.trim() === "" ? 0 : input.lowStockThreshold;
  return {
    name: normalizeName(input.name, "ของ", 150),
    category_id: input.categoryId,
    unit_id: input.unitId,
    low_stock_threshold: parseWhole(raw, "เกณฑ์ใกล้หมด", 0, 1_000_000),
  };
}

export async function createItem(supabase: SupabaseClient, input: SupplyItemInput): Promise<{ id: string; name: string }> {
  await actorId(supabase, "create");
  const fields = itemFields(input);
  await assertActiveLookups(fields.category_id, fields.unit_id);
  const { data, error } = await db().from("supply_items").insert(fields).select("id, name").single();
  if (error) throw duplicate(error, "ของ");
  return data;
}

export async function updateItem(supabase: SupabaseClient, id: string, input: SupplyItemInput): Promise<void> {
  await actorId(supabase, "update");
  const fields = itemFields(input);
  // An item may keep a category/unit that was deactivated later; only a newly chosen one must be active.
  const { data: current, error: currentError } = await db().from("supply_items").select("category_id, unit_id").eq("id", id).maybeSingle();
  if (currentError) throw new Error(currentError.message);
  if (!current) throw new Error("ไม่พบรายการของ");
  await assertActiveLookups(
    fields.category_id === current.category_id ? null : fields.category_id,
    fields.unit_id === current.unit_id ? null : fields.unit_id,
  );
  const { error } = await db().from("supply_items").update(fields).eq("id", id);
  if (error) throw duplicate(error, "ของ");
}

export async function setItemActive(supabase: SupabaseClient, id: string, active: boolean): Promise<void> {
  await actorId(supabase, "update");
  const { error } = await db().from("supply_items").update({ is_active: active }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteItem(supabase: SupabaseClient, id: string): Promise<void> {
  await actorId(supabase, "delete");
  const [movements, lines] = await Promise.all([
    db().from("supply_movements").select("id").eq("item_id", id).limit(1),
    db().from("supply_request_lines").select("id").eq("item_id", id).limit(1),
  ]);
  if (movements.error || lines.error) throw new Error((movements.error ?? lines.error)!.message);
  if (movements.data?.length || lines.data?.length) throw new Error("ลบไม่ได้ เพราะของนี้มีประวัติแล้ว ให้ปิดใช้งานแทน");
  const { data: row } = await db().from("supply_items").select("photo_path").eq("id", id).maybeSingle();
  const { error } = await db().from("supply_items").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await removeSupplyPhoto(row?.photo_path);
}

/**
 * Replaces (file) or removes (null) the photo of an item. Adding a first photo to a freshly created item
 * needs only `create`; changing an existing one needs `update`.
 */
export async function setItemPhoto(supabase: SupabaseClient, itemId: string, file: File | null, action: "create" | "update" = "update"): Promise<void> {
  await actorId(supabase, action);
  const { data: current, error: currentError } = await db().from("supply_items").select("photo_path").eq("id", itemId).maybeSingle();
  if (currentError) throw new Error(currentError.message);
  if (!current) throw new Error("ไม่พบรายการของ");
  if (action === "create" && current.photo_path) throw new Error("รายการนี้มีรูปอยู่แล้ว");
  const path = file ? await uploadSupplyPhoto(file) : null;
  const { error } = await db().from("supply_items").update({ photo_path: path }).eq("id", itemId);
  if (error) {
    await removeSupplyPhoto(path);
    throw new Error(error.message);
  }
  await removeSupplyPhoto(current.photo_path);
}

// ---- Stock ----

export async function receiveStock(supabase: SupabaseClient, itemId: string, qty: number | string, note: string | null): Promise<void> {
  const actor = await actorId(supabase, "create");
  await callSupplyRpc("supply_receive", { p_actor: actor, p_item: itemId, p_qty: parseWhole(qty, "จำนวนที่รับเข้า", 1, 1_000_000), p_note: note });
}

/** A signed correction (e.g. -3 after a count). The note is mandatory. */
export async function adjustStock(supabase: SupabaseClient, itemId: string, delta: number | string, note: string | null): Promise<void> {
  const actor = await actorId(supabase, "update");
  if (!note?.trim()) throw new SupplyError("note_required", "กรุณาระบุเหตุผลการปรับยอด");
  const value = parseWhole(delta, "จำนวนที่ปรับ", -1_000_000, 1_000_000);
  if (value === 0) throw new SupplyError("invalid_request", "จำนวนที่ปรับต้องไม่เป็นศูนย์");
  await callSupplyRpc("supply_adjust", { p_actor: actor, p_item: itemId, p_delta: value, p_note: note });
}

export interface SupplyMovementRow {
  id: number;
  kind: "receipt" | "issue" | "adjustment";
  qty: number;
  note: string | null;
  requestNo: number | null;
  createdByName: string | null;
  createdAt: string;
}

/** Newest first, last 200 movements of one item. */
export async function listMovements(supabase: SupabaseClient, itemId: string): Promise<SupplyMovementRow[]> {
  await actorId(supabase, "read");
  const { data, error } = await db()
    .from("supply_movements")
    .select("id, kind, qty, note, created_by, created_at, supply_requests ( request_no )")
    .eq("item_id", itemId)
    .order("id", { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    id: number; kind: SupplyMovementRow["kind"]; qty: number; note: string | null; created_by: string | null; created_at: string;
    supply_requests: { request_no: number } | { request_no: number }[] | null;
  }[];
  const actorIds = [...new Set(rows.map((row) => row.created_by).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  if (actorIds.length) {
    const { data: profiles } = await db().from("profiles").select("id, username").in("id", actorIds);
    for (const profile of (profiles ?? []) as unknown as { id: string; username: string }[]) names.set(profile.id, profile.username);
  }
  return rows.map((row) => ({
    id: Number(row.id),
    kind: row.kind,
    qty: row.qty,
    note: row.note,
    requestNo: one(row.supply_requests)?.request_no ?? null,
    createdByName: row.created_by ? (names.get(row.created_by) ?? null) : null,
    createdAt: row.created_at,
  }));
}

export interface SupplySummary {
  pending: number;
  low: number;
  out: number;
}

/** Numbers for the summary strip: pending requests, and low / out-of-stock active items. */
export async function getSupplySummary(supabase: SupabaseClient): Promise<SupplySummary> {
  await actorId(supabase, "read");
  const [pending, items] = await Promise.all([
    db().from("supply_requests").select("id", { count: "exact" }).eq("status", "pending").limit(1),
    listItems(supabase),
  ]);
  if (pending.error) throw new Error(pending.error.message);
  const active = items.filter((item) => item.isActive);
  return {
    pending: pending.count ?? 0,
    low: active.filter((item) => item.status === "low").length,
    out: active.filter((item) => item.status === "out").length,
  };
}

export interface CreateItemInput {
  name: string;
  categoryId?: string | null;
  newCategoryName?: string | null;
  unitId?: string | null;
  newUnitName?: string | null;
  lowStockThreshold: number | string;
  openingQty: number | string;
}

/**
 * Creates an item (and its category/unit by name when new) with an optional opening receipt in one
 * database transaction. Exactly one of id / new name is required for the category and for the unit.
 */
export async function createItemWithOpening(supabase: SupabaseClient, input: CreateItemInput): Promise<string> {
  const actor = await actorId(supabase, "create");
  const blankToZero = (value: number | string) => (typeof value === "string" && value.trim() === "" ? 0 : value);
  const categoryName = input.newCategoryName?.trim() ? normalizeName(input.newCategoryName, "ประเภท", 100) : null;
  const unitName = input.newUnitName?.trim() ? normalizeName(input.newUnitName, "หน่วยนับ", 100) : null;
  const categoryId = input.categoryId || null;
  const unitId = input.unitId || null;
  if (!categoryId === !categoryName) throw new SupplyError("invalid_request", "กรุณาเลือกประเภท หรือพิมพ์ชื่อประเภทใหม่");
  if (!unitId === !unitName) throw new SupplyError("invalid_request", "กรุณาเลือกหน่วยนับ หรือพิมพ์ชื่อหน่วยใหม่");
  return callSupplyRpc<string>("supply_create_item", {
    p_actor: actor,
    p_name: normalizeName(input.name, "ของ", 150),
    p_category_id: categoryId,
    p_category_name: categoryName,
    p_unit_id: unitId,
    p_unit_name: unitName,
    p_threshold: parseWhole(blankToZero(input.lowStockThreshold), "เกณฑ์ใกล้หมด", 0, 1_000_000),
    p_opening_qty: parseWhole(blankToZero(input.openingQty), "จำนวนตั้งต้น", 0, 1_000_000),
  });
}
