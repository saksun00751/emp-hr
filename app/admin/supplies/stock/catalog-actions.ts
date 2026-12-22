"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import {
  createItemWithOpening, createLookup, deleteItem, deleteLookup, renameLookup, setItemActive, setItemPhoto, setLookupActive, updateItem,
  type LookupTable,
} from "@/lib/supply-catalog";
import type { SupplyActionState } from "../actions";

const TABLES: readonly string[] = ["supply_categories", "supply_units"];
const NEW = "__new__";

async function run(work: (supabase: Awaited<ReturnType<typeof createServerActionSupabaseClient>>) => Promise<string>, fallback: string): Promise<SupplyActionState> {
  try {
    const notice = await work(await createServerActionSupabaseClient());
    revalidatePath("/admin/supplies/stock");
    revalidatePath("/admin/supplies");
    return { notice };
  } catch (error) {
    return { error: error instanceof Error ? error.message : fallback };
  }
}

/** The chosen photo, or null when the file input was left empty. */
function formFile(form: FormData): File | null {
  const value = form.get("photo");
  return value instanceof File && value.size > 0 ? value : null;
}

function lookupTable(form: FormData): LookupTable {
  const table = form.get("table")?.toString() ?? "";
  if (!TABLES.includes(table)) throw new Error("ไม่พบรายการที่ต้องการ");
  return table as LookupTable;
}

export async function saveLookupAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    const table = lookupTable(form);
    const id = form.get("id")?.toString() ?? "";
    const name = form.get("name")?.toString() ?? "";
    if (id) { await renameLookup(supabase, table, id, name); return "แก้ไขเรียบร้อยแล้ว"; }
    await createLookup(supabase, table, name);
    return "เพิ่มเรียบร้อยแล้ว";
  }, "บันทึกไม่สำเร็จ");
}

export async function toggleLookupAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    await setLookupActive(supabase, lookupTable(form), form.get("id")?.toString() ?? "", form.get("active")?.toString() === "true");
    return "บันทึกสถานะแล้ว";
  }, "บันทึกไม่สำเร็จ");
}

export async function deleteLookupAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    await deleteLookup(supabase, lookupTable(form), form.get("id")?.toString() ?? "");
    return "ลบเรียบร้อยแล้ว";
  }, "ลบไม่สำเร็จ");
}

/** The add-item form: category/unit are either an existing id or the sentinel "__new__" plus a typed name. */
export async function createItemAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    const category = form.get("categoryId")?.toString() ?? "";
    const unit = form.get("unitId")?.toString() ?? "";
    const id = await createItemWithOpening(supabase, {
      name: form.get("name")?.toString() ?? "",
      categoryId: category === NEW ? null : category,
      newCategoryName: category === NEW ? (form.get("newCategoryName")?.toString() ?? "") : null,
      unitId: unit === NEW ? null : unit,
      newUnitName: unit === NEW ? (form.get("newUnitName")?.toString() ?? "") : null,
      lowStockThreshold: form.get("lowStockThreshold")?.toString() ?? "",
      openingQty: form.get("openingQty")?.toString() ?? "",
    });
    const photo = formFile(form);
    if (photo) {
      // The item already exists; a bad photo must not make the admin resubmit (and duplicate) the form.
      try { await setItemPhoto(supabase, id, photo, "create"); }
      catch (error) { return `เพิ่มของแล้ว แต่อัปโหลดรูปไม่สำเร็จ: ${error instanceof Error ? error.message : "ลองใหม่จากเมนูแก้ไข"}`; }
    }
    return "เพิ่มของแล้ว";
  }, "เพิ่มของไม่สำเร็จ");
}

export async function updateItemAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    await updateItem(supabase, form.get("id")?.toString() ?? "", {
      name: form.get("name")?.toString() ?? "",
      categoryId: form.get("categoryId")?.toString() ?? "",
      unitId: form.get("unitId")?.toString() ?? "",
      lowStockThreshold: form.get("lowStockThreshold")?.toString() ?? "",
    });
    const photo = formFile(form);
    if (photo) await setItemPhoto(supabase, form.get("id")?.toString() ?? "", photo);
    else if (form.get("removePhoto") === "on") await setItemPhoto(supabase, form.get("id")?.toString() ?? "", null);
    return "แก้ไขรายการของแล้ว";
  }, "บันทึกไม่สำเร็จ");
}

export async function toggleItemAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    await setItemActive(supabase, form.get("id")?.toString() ?? "", form.get("active")?.toString() === "true");
    return "บันทึกสถานะแล้ว";
  }, "บันทึกไม่สำเร็จ");
}

export async function deleteItemAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    await deleteItem(supabase, form.get("id")?.toString() ?? "");
    return "ลบรายการของแล้ว";
  }, "ลบไม่สำเร็จ");
}
