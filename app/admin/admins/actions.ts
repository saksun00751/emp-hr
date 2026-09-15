"use server";

import { revalidatePath } from "next/cache";
import {
  createAdmin,
  deleteAdmin,
  resetAdminPassword,
  setAdminActive,
  setAdminEmployeeLink,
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
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function createAdminAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const username = formData.get("username")?.toString().trim() ?? "";
  const contactEmail = formData.get("contactEmail")?.toString().trim() || null;

  if (!username) {
    return { error: "Username is required." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const result = await createAdmin(supabase, {
      username,
      contactEmail,
    });
    revalidatePath("/admin/admins");
    return {
      notice: `Created "${result.username}". Temporary password: ${result.temporaryPassword} (shown once — relay it to them out of band).`,
    };
  } catch (err) {
    return { error: errorMessage(err, "Could not create the Admin account.") };
  }
}

export async function updateAdminUsernameAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const username = formData.get("username")?.toString().trim() ?? "";

  if (!adminId || !username) {
    return { error: "Username is required." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const updated = await updateAdminUsername(supabase, adminId, username);
    revalidatePath("/admin/admins");
    return { notice: `Renamed to "${updated.username}".` };
  } catch (err) {
    return { error: errorMessage(err, "Could not rename the Admin account.") };
  }
}

export async function resetAdminPasswordAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";

  if (!adminId) {
    return { error: "Missing Admin id." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const result = await resetAdminPassword(supabase, adminId);
    revalidatePath("/admin/admins");
    return {
      notice: `New temporary password: ${result.temporaryPassword} (shown once — relay it to them out of band).`,
    };
  } catch (err) {
    return { error: errorMessage(err, "Could not reset the password.") };
  }
}

export async function setAdminActiveAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const isActive = formData.get("isActive")?.toString() === "true";

  if (!adminId) {
    return { error: "Missing Admin id." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setAdminActive(supabase, adminId, isActive);
    revalidatePath("/admin/admins");
    return { notice: isActive ? "Account reactivated." : "Account deactivated." };
  } catch (err) {
    return { error: errorMessage(err, "Could not update the account status.") };
  }
}

export async function setAdminEmployeeLinkAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const employeeId = formData.get("employeeId")?.toString().trim() || null;

  if (!adminId) {
    return { error: "Missing Admin id." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setAdminEmployeeLink(supabase, adminId, employeeId);
    revalidatePath("/admin/admins");
    return {
      notice: employeeId
        ? `Linked to Employee ${employeeId}.`
        : "Employee link removed.",
    };
  } catch (err) {
    return { error: errorMessage(err, "Could not update the Employee link.") };
  }
}

export async function deleteAdminAction(
  _prevState: AdminsActionState,
  formData: FormData
): Promise<AdminsActionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";

  if (!adminId) {
    return { error: "Missing Admin id." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await deleteAdmin(supabase, adminId);
    revalidatePath("/admin/admins");
    return { notice: "Account permanently deleted." };
  } catch (err) {
    return { error: errorMessage(err, "Could not delete the Admin account.") };
  }
}
