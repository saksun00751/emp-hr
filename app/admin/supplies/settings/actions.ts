"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import {
  createItem, createLookup, deleteItem, deleteLookup, renameLookup, setItemActive, setLookupActive, updateItem,
  type LookupTable,
} from "@/lib/supply-catalog";
import type { SupplyActionState } from "../actions";

const TABLES: readonly string[] = ["supply_categories", "supply_units"];

async function run(work: (supabase: Awaited<ReturnType<typeof createServerActionSupabaseClient>>) => Promise<string>, fallback: string): Promise<SupplyActionState> {
  try {
    const notice = await work(await createServerActionSupabaseClient());
    revalidatePath("/admin/supplies/settings");
    revalidatePath("/admin/supplies/stock");
    return { notice };
  } catch (error) {
    return { error: error instanceof Error ? error.message : fallback };
  }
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

export async function saveItemAction(_p: SupplyActionState, form: FormData): Promise<SupplyActionState> {
  return run(async (supabase) => {
    const input = {
      name: form.get("name")?.toString() ?? "",
      categoryId: form.get("categoryId")?.toString() ?? "",
      unitId: form.get("unitId")?.toString() ?? "",
      lowStockThreshold: form.get("lowStockThreshold")?.toString() ?? "",
    };
    const id = form.get("id")?.toString() ?? "";
    if (id) { await updateItem(supabase, id, input); return "แก้ไขรายการของแล้ว"; }
    await createItem(supabase, input);
    return "เพิ่มรายการของแล้ว ไปรับของเข้าที่แท็บคลัง";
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
