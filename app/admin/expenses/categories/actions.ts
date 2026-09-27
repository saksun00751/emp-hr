"use server";

import { revalidatePath } from "next/cache";
import { createExpenseCategory, deleteExpenseCategory, setExpenseCategoryActive, updateExpenseCategory } from "@/lib/expense-categories";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Actions behind /admin/expenses/categories — thin wrappers around lib/expense-categories.ts. */

export interface ExpenseCategoriesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function revalidate() {
  revalidatePath("/admin/expenses/categories");
  revalidatePath("/admin/expenses");
}

function readInput(formData: FormData) {
  return {
    name: formData.get("name")?.toString() ?? "",
    sortOrder: formData.get("sortOrder")?.toString() ?? "",
  };
}

export async function createExpenseCategoryAction(_prev: ExpenseCategoriesActionState, formData: FormData): Promise<ExpenseCategoriesActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    const type = await createExpenseCategory(supabase, readInput(formData));
    revalidate();
    return { notice: `เพิ่มหมวดค่าใช้จ่าย "${type.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มหมวดค่าใช้จ่ายได้") };
  }
}

export async function updateExpenseCategoryAction(_prev: ExpenseCategoriesActionState, formData: FormData): Promise<ExpenseCategoriesActionState> {
  const id = formData.get("categoryId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสหมวดค่าใช้จ่าย" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await updateExpenseCategory(supabase, id, readInput(formData));
    revalidate();
    return { notice: "แก้ไขหมวดค่าใช้จ่ายเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขหมวดค่าใช้จ่ายได้") };
  }
}

export async function setExpenseCategoryActiveAction(_prev: ExpenseCategoriesActionState, formData: FormData): Promise<ExpenseCategoriesActionState> {
  const id = formData.get("categoryId")?.toString() ?? "";
  const active = formData.get("active")?.toString() === "yes";
  if (!id) return { error: "ไม่พบรหัสหมวดค่าใช้จ่าย" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await setExpenseCategoryActive(supabase, id, active);
    revalidate();
    return { notice: active ? "เปิดใช้งานหมวดค่าใช้จ่ายแล้ว" : "ปิดใช้งานหมวดค่าใช้จ่ายแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะหมวดค่าใช้จ่ายได้") };
  }
}

export async function deleteExpenseCategoryAction(_prev: ExpenseCategoriesActionState, formData: FormData): Promise<ExpenseCategoriesActionState> {
  const id = formData.get("categoryId")?.toString() ?? "";
  if (!id) return { error: "ไม่พบรหัสหมวดค่าใช้จ่าย" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteExpenseCategory(supabase, id);
    revalidate();
    return { notice: "ลบหมวดค่าใช้จ่ายแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถลบหมวดค่าใช้จ่ายได้") };
  }
}
