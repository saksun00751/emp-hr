"use server";

import { revalidatePath } from "next/cache";
import { changePassword, getCurrentProfile, updateOwnProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface ChangeOwnPasswordFormState {
  error?: string;
  notice?: string;
}

export interface UpdateOwnProfileFormState {
  error?: string;
  notice?: string;
}

/**
 * Server Action behind the "edit my info" control on `/admin/profile` —
 * a thin wrapper around `lib/auth.ts#updateOwnProfile`, no business logic
 * here, per the spec's "UI contains no business logic" testing decision.
 */
export async function updateOwnProfileAction(
  _prevState: UpdateOwnProfileFormState,
  formData: FormData
): Promise<UpdateOwnProfileFormState> {
  const username = formData.get("username")?.toString().trim() ?? "";
  const displayName = formData.get("displayName")?.toString().trim() ?? "";
  const contactEmail = formData.get("contactEmail")?.toString().trim() || null;

  if (!username || !displayName) {
    return { error: "กรุณากรอกชื่อที่ใช้แสดงและชื่อผู้ใช้" };
  }

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    return { error: "ยังไม่ได้เข้าสู่ระบบ" };
  }

  try {
    await updateOwnProfile(supabase, { username, displayName, contactEmail });
    revalidatePath("/admin/profile");
    revalidatePath("/admin");
    return { notice: "บันทึกข้อมูลเรียบร้อยแล้ว" };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "ไม่สามารถบันทึกข้อมูลได้",
    };
  }
}

const MIN_PASSWORD_LENGTH = 8;

/**
 * Server Action behind the voluntary "change my password" control on
 * `/admin/profile` — distinct from `app/change-password/actions.ts`'s
 * `changePasswordAction`, which only runs for the *forced* first-login
 * flow (gated by `requiresPasswordChange`) and redirects to `/admin` on
 * success. This one is reachable any time a signed-in Owner/Admin wants
 * to rotate their own password voluntarily, and just reports success
 * inline (the caller stays on `/admin/profile`, modal open) rather than
 * navigating away.
 *
 * Re-checks the caller's own session server-side before calling
 * `lib/auth.ts#changePassword`, which updates the Supabase Auth password
 * for *that* session's user only — there is no id parameter here, so this
 * can never be used to change anyone else's password (that's
 * `lib/admins.ts#resetAdminPassword`, Owner-only, a different flow).
 */
export async function changeOwnPasswordAction(
  _prevState: ChangeOwnPasswordFormState,
  formData: FormData
): Promise<ChangeOwnPasswordFormState> {
  const password = formData.get("password")?.toString() ?? "";
  const confirmPassword = formData.get("confirmPassword")?.toString() ?? "";

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `รหัสผ่านต้องมีความยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`,
    };
  }

  if (password !== confirmPassword) {
    return { error: "รหัสผ่านไม่ตรงกัน" };
  }

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    return { error: "ยังไม่ได้เข้าสู่ระบบ" };
  }

  try {
    await changePassword(supabase, password);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "ไม่สามารถอัปเดตรหัสผ่านได้",
    };
  }

  return { notice: "เปลี่ยนรหัสผ่านเรียบร้อยแล้ว" };
}
