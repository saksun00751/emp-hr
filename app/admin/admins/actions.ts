"use server";

import { revalidatePath } from "next/cache";
import {
  createAdmin,
  deleteAdmin,
  resetAdminPassword,
  setAdminActive,
  updateAdminDisplayName,
  updateAdminUsername,
} from "@/lib/admins";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Ticket 04: Server Actions behind the Owner-only /admin/admins UI. Each
 * one is a thin wrapper around `lib/admins.ts` — no business logic here,
 * per the spec's "UI contains no business logic" testing decision. Every
 * function in `lib/admins.ts` re-checks `role = owner` itself (and RLS
 * backs that up at the database layer), so an Admin who somehow reached
 * this page or called these actions directly still gets denied — this
 * layer doesn't need its own redundant role check to be safe, only to
 * surface a readable message.
 */

export interface AdminsActionState {
  error?: string;
  notice?: string;
  temporaryPassword?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function createAdminAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const username = formData.get("username")?.toString().trim() ?? "";
  const displayName = formData.get("displayName")?.toString().trim() ?? "";
  const contactEmail = formData.get("contactEmail")?.toString().trim() || null;

  if (!username || !displayName) {
    return { error: "กรุณากรอกชื่อที่ใช้แสดงและชื่อผู้ใช้" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const result = await createAdmin(supabase, {
      username,
      displayName,
      contactEmail,
    });
    revalidatePath("/admin/admins");
    return {
      notice: `สร้าง "${result.username}" เรียบร้อยแล้ว`,
      temporaryPassword: result.temporaryPassword,
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถสร้างบัญชีผู้ดูแลระบบได้") };
  }
}

export async function updateAdminUsernameAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const username = formData.get("username")?.toString().trim() ?? "";

  if (!adminId || !username) {
    return { error: "กรุณากรอกชื่อผู้ใช้" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const updated = await updateAdminUsername(supabase, adminId, username);
    revalidatePath("/admin/admins");
    return { notice: `เปลี่ยนชื่อผู้ใช้เป็น "${updated.username}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนชื่อผู้ใช้ได้") };
  }
}

export async function updateAdminDetailsAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const username = formData.get("username")?.toString().trim() ?? "";
  const displayName = formData.get("displayName")?.toString().trim() ?? "";

  if (!adminId || !username || !displayName) return { error: "กรุณากรอกชื่อที่ใช้แสดงและชื่อผู้ใช้" };

  const supabase = await createServerActionSupabaseClient();
  try {
    await updateAdminUsername(supabase, adminId, username);
    await updateAdminDisplayName(supabase, adminId, displayName);
    revalidatePath("/admin/admins");
    return { notice: "บันทึกข้อมูลผู้ดูแลระบบแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถบันทึกข้อมูลผู้ดูแลระบบได้") };
  }
}

export async function resetAdminPasswordAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";

  if (!adminId) {
    return { error: "ไม่พบรหัสผู้ดูแลระบบ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const result = await resetAdminPassword(supabase, adminId);
    revalidatePath("/admin/admins");
    return {
      notice: "สร้างรหัสผ่านชั่วคราวใหม่แล้ว",
      temporaryPassword: result.temporaryPassword,
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถรีเซ็ตรหัสผ่านได้") };
  }
}

export async function setAdminActiveAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const isActive = formData.get("isActive")?.toString() === "true";

  if (!adminId) {
    return { error: "ไม่พบรหัสผู้ดูแลระบบ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setAdminActive(supabase, adminId, isActive);
    revalidatePath("/admin/admins");
    return { notice: isActive ? "เปิดใช้งานบัญชีอีกครั้งแล้ว" : "ปิดใช้งานบัญชีแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะบัญชีได้") };
  }
}

export async function deleteAdminAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";

  if (!adminId) {
    return { error: "ไม่พบรหัสผู้ดูแลระบบ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await deleteAdmin(supabase, adminId);
    revalidatePath("/admin/admins");
    return { notice: "ลบบัญชีถาวรเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถลบบัญชีผู้ดูแลระบบได้") };
  }
}
