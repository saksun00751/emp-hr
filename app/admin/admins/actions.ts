"use server";

import { revalidatePath } from "next/cache";
import {
  createAdmin,
  deleteAdmin,
  resetAdminPassword,
  setAdminActive,
  updateAdminContactPhone,
  updateAdminDisplayName,
} from "@/lib/admins";
import { assignPermissionPreset, listPermissionPresets } from "@/lib/permissions";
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
  warning?: string;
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
  const contactPhone = formData.get("contactPhone")?.toString().trim() || null;
  const role = formData.get("role")?.toString() === "owner" ? "owner" : "admin";
  // "none" is the explicit "assign later" choice. Owners never have a preset.
  const presetValue = role === "owner" ? "none" : formData.get("presetId")?.toString() ?? "none";
  const presetId = presetValue === "none" ? null : Number(presetValue);

  if (!username || !displayName) {
    return { error: "กรุณากรอกชื่อที่ใช้แสดงและชื่อผู้ใช้" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    // Checked before the account exists, so a stale choice creates nothing.
    if (presetId !== null && !(await listPermissionPresets(supabase)).some((preset) => preset.id === presetId)) {
      return { error: "ไม่พบชุดสิทธิ์ที่เลือก กรุณาเลือกใหม่" };
    }

    const result = await createAdmin(supabase, { role, username, displayName, contactPhone });

    // The temporary password is shown only once, so a failure from here on
    // must not turn the whole action into an error.
    let warning: string | undefined;
    if (presetId !== null) {
      try {
        await assignPermissionPreset(supabase, result.id, presetId);
      } catch {
        warning = "สร้างบัญชีแล้ว แต่กำหนดชุดสิทธิ์ไม่สำเร็จ กรุณากำหนดที่หน้า สิทธิ์การเข้าถึง";
      }
    }

    revalidatePath("/admin/admins");
    revalidatePath("/admin/permissions");
    return {
      notice: `สร้าง "${result.username}" เรียบร้อยแล้ว`,
      temporaryPassword: result.temporaryPassword,
      warning,
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถสร้างบัญชีผู้ดูแลระบบได้") };
  }
}

export async function updateAdminDetailsAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const displayName = formData.get("displayName")?.toString().trim() ?? "";

  if (!adminId || !displayName) return { error: "กรุณากรอกชื่อที่ใช้แสดง" };

  // Re-assigning the same preset would rewrite every grant, so only a change counts.
  const presetValue = formData.get("presetId")?.toString() ?? "";
  const presetChanged = presetValue !== "" && presetValue !== formData.get("currentPresetId")?.toString();

  const supabase = await createServerActionSupabaseClient();
  try {
    // First, so that an invalid phone number saves nothing.
    await updateAdminContactPhone(supabase, adminId, formData.get("contactPhone")?.toString() ?? null);
    await updateAdminDisplayName(supabase, adminId, displayName);
    if (presetChanged) {
      await assignPermissionPreset(supabase, adminId, Number(presetValue));
      revalidatePath("/admin/permissions");
      revalidatePath(`/admin/permissions/${adminId}`);
    }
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
