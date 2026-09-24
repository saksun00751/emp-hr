"use server";

import { revalidatePath } from "next/cache";
import {
  createCatalogItem,
  isCatalogKind,
  renameCatalogItem,
  setCatalogItemActive,
  CATALOG_LABELS,
} from "@/lib/vehicle-catalog";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Actions behind /admin/vehicles/catalog — thin wrappers around lib/vehicle-catalog.ts. */

export interface CatalogActionState {
  error?: string;
  notice?: string;
  /** Changes on every result so identical consecutive results still re-trigger effects. */
  at?: number;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function revalidate() {
  revalidatePath("/admin/vehicles/catalog");
  revalidatePath("/admin/vehicles");
}

export async function createCatalogItemAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  if (!isCatalogKind(kind)) return { error: "ไม่พบประเภทรายการ", at: Date.now() };
  const supabase = await createServerActionSupabaseClient();
  try {
    const item = await createCatalogItem(supabase, kind, {
      name: formData.get("name")?.toString() ?? "",
      brandId: formData.get("brandId")?.toString() || null,
    });
    revalidate();
    return { notice: `เพิ่ม${CATALOG_LABELS[kind]} "${item.name}" เรียบร้อยแล้ว`, at: Date.now() };
  } catch (err) {
    return { error: errorMessage(err, `ไม่สามารถเพิ่ม${CATALOG_LABELS[kind]}ได้`), at: Date.now() };
  }
}

export async function renameCatalogItemAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  const id = formData.get("id")?.toString() ?? "";
  if (!isCatalogKind(kind) || !id) return { error: "ไม่พบรายการ", at: Date.now() };
  const supabase = await createServerActionSupabaseClient();
  try {
    await renameCatalogItem(supabase, kind, id, formData.get("name")?.toString() ?? "");
    revalidate();
    return { notice: "แก้ไขชื่อเรียบร้อยแล้ว", at: Date.now() };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขชื่อได้"), at: Date.now() };
  }
}

export async function setCatalogItemActiveAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  const id = formData.get("id")?.toString() ?? "";
  const active = formData.get("active")?.toString() === "yes";
  if (!isCatalogKind(kind) || !id) return { error: "ไม่พบรายการ", at: Date.now() };
  const supabase = await createServerActionSupabaseClient();
  try {
    await setCatalogItemActive(supabase, kind, id, active);
    revalidate();
    return { notice: active ? "เปิดใช้งานแล้ว" : "ปิดใช้งานแล้ว", at: Date.now() };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะได้"), at: Date.now() };
  }
}
