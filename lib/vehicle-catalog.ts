import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin-managed vehicle catalogs: types (ประเภท), brands (ยี่ห้อ) and models
 * (รุ่น, each belonging to a brand). Same two-layer pattern as lib/vehicles.ts
 * on the `vehicles` permission resource: `requireCan` first (read → read,
 * add → create, rename / activate / deactivate → update), then writes go
 * through the service-role client. Entries are never deleted — deactivate
 * them; vehicles keep their reference and pickers hide inactive entries.
 * Renaming a brand or model updates the legacy `vehicles.brand` / `.model`
 * text through DB triggers (migration 20260928090000).
 */

export const CATALOG_KINDS = ["type", "brand", "model"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

const TABLES: Record<CatalogKind, string> = {
  type: "vehicle_types",
  brand: "vehicle_brands",
  model: "vehicle_models",
};

export const CATALOG_LABELS: Record<CatalogKind, string> = {
  type: "ประเภทรถ",
  brand: "ยี่ห้อรถ",
  model: "รุ่นรถ",
};

export interface CatalogItem {
  id: string;
  name: string;
  isActive: boolean;
  /** Only set for models. */
  brandId: string | null;
}

export interface VehicleCatalogs {
  types: CatalogItem[];
  brands: CatalogItem[];
  models: CatalogItem[];
}

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "vehicles", action);
}

export function isCatalogKind(value: unknown): value is CatalogKind {
  return typeof value === "string" && (CATALOG_KINDS as readonly string[]).includes(value);
}

/** Trimmed, single-spaced, non-empty name of at most 100 characters. */
export function normalizeCatalogName(raw: string, kind: CatalogKind): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error(`กรุณากรอกชื่อ${CATALOG_LABELS[kind]}`);
  if (name.length > 100) throw new Error(`ชื่อ${CATALOG_LABELS[kind]}ยาวเกินไป (ไม่เกิน 100 ตัวอักษร)`);
  return name;
}

interface CatalogRow {
  id: string;
  name: string;
  is_active: boolean;
  brand_id?: string | null;
}

function toItem(row: CatalogRow): CatalogItem {
  return { id: row.id, name: row.name, isActive: row.is_active, brandId: row.brand_id ?? null };
}

function columns(kind: CatalogKind): string {
  return kind === "model" ? "id, name, is_active, brand_id" : "id, name, is_active";
}

function writeError(kind: CatalogKind, error: { code?: string; message: string }): Error {
  if (error.code === "23505") return new Error(`มี${CATALOG_LABELS[kind]}ชื่อนี้อยู่แล้ว`);
  if (error.code === "23503" && kind === "model") return new Error("ไม่พบยี่ห้อที่เลือก");
  if (error.code === "22P02") return new Error("รหัสที่ระบุไม่ถูกต้อง");
  return new Error(error.message);
}

async function readCatalog(supabase: SupabaseClient, kind: CatalogKind): Promise<CatalogItem[]> {
  const { data, error } = await supabase.from(TABLES[kind]).select(columns(kind)).order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as CatalogRow[]).map(toItem);
}

/** All three catalogs, inactive entries included. Requires `vehicles:read`. */
export async function listAllCatalogs(supabase: SupabaseClient): Promise<VehicleCatalogs> {
  await requireCan(supabase, "read");
  const [types, brands, models] = await Promise.all(CATALOG_KINDS.map((kind) => readCatalog(supabase, kind)));
  return { types, brands, models };
}

export interface CreateCatalogInput {
  name: string;
  /** Required when `kind` is `model`. */
  brandId?: string | null;
}

/** Adds an entry. Requires `vehicles:create`. */
export async function createCatalogItem(
  supabase: SupabaseClient,
  kind: CatalogKind,
  input: CreateCatalogInput
): Promise<CatalogItem> {
  await requireCan(supabase, "create");
  const name = normalizeCatalogName(input.name, kind);

  const values: Record<string, unknown> = { name };
  if (kind === "model") {
    if (!input.brandId) throw new Error("กรุณาเลือกยี่ห้อของรุ่นรถ");
    values.brand_id = input.brandId;
  }

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .insert(values)
    .select(columns(kind))
    .single();
  if (error || !data) throw error ? writeError(kind, error) : new Error(`ไม่สามารถเพิ่ม${CATALOG_LABELS[kind]}ได้`);
  return toItem(data as unknown as CatalogRow);
}

/** Renames an entry (vehicles using it pick the new name up via triggers). Requires `vehicles:update`. */
export async function renameCatalogItem(
  supabase: SupabaseClient,
  kind: CatalogKind,
  id: string,
  rawName: string
): Promise<void> {
  await requireCan(supabase, "update");
  const name = normalizeCatalogName(rawName, kind);

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw writeError(kind, error);
  if (!data) throw new Error(`ไม่พบ${CATALOG_LABELS[kind]}นี้`);
}

/** Hides (or re-shows) an entry in the pickers; vehicles keep their reference. Requires `vehicles:update`. */
export async function setCatalogItemActive(
  supabase: SupabaseClient,
  kind: CatalogKind,
  id: string,
  isActive: boolean
): Promise<void> {
  await requireCan(supabase, "update");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw writeError(kind, error);
  if (!data) throw new Error(`ไม่พบ${CATALOG_LABELS[kind]}นี้`);
}
