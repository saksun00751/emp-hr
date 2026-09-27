"use server";

import { revalidatePath } from "next/cache";
import {
  ACTIONS,
  assignPermissionPreset,
  createPermissionPreset,
  RESOURCES,
  setPermissionGrant,
  setPermissionPresetGrant,
  type Action,
  type Resource,
} from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Ticket 05: the single Server Action behind the Owner-only
 * /admin/permissions matrix UI — a thin wrapper around
 * `lib/permissions.ts#setPermissionGrant`, no business logic here, per the
 * spec's "UI contains no business logic" testing decision.
 * `setPermissionGrant` re-checks `role = owner` itself (and RLS backs
 * that up at the database layer), so an Admin who somehow reached this
 * page or called this action directly still gets denied.
 */

export interface TogglePermissionState {
  error?: string;
  notice?: string;
  presetId?: number;
}

export async function createPermissionPresetAction(
  _prevState: TogglePermissionState,
  formData: FormData
): Promise<TogglePermissionState> {
  const name = formData.get("name")?.toString() ?? "";
  const description = formData.get("description")?.toString() ?? "";
  const supabase = await createServerActionSupabaseClient();
  try {
    const preset = await createPermissionPreset(supabase, name, description);
    revalidatePath("/admin/permissions");
    return { notice: "สร้างชุดสิทธิ์แล้ว", presetId: preset.id };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถสร้างชุดสิทธิ์ได้" };
  }
}

export async function assignPermissionPresetAction(
  _prevState: TogglePermissionState,
  formData: FormData
): Promise<TogglePermissionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const presetId = Number(formData.get("presetId"));
  if (!adminId || !Number.isSafeInteger(presetId) || presetId <= 0) return { error: "กรุณาเลือกชุดสิทธิ์" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await assignPermissionPreset(supabase, adminId, presetId);
    revalidatePath("/admin/permissions");
    revalidatePath(`/admin/permissions/${adminId}`);
    return { notice: "กำหนดชุดสิทธิ์ให้ผู้ดูแลระบบแล้ว" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถกำหนดชุดสิทธิ์ได้" };
  }
}

export async function togglePresetPermissionAction(
  _prevState: TogglePermissionState,
  formData: FormData
): Promise<TogglePermissionState> {
  const presetId = Number(formData.get("presetId"));
  const resource = formData.get("resource")?.toString() ?? "";
  const action = formData.get("action")?.toString() ?? "";
  const nextGranted = formData.get("nextGranted")?.toString() === "true";
  if (!Number.isSafeInteger(presetId) || presetId <= 0 || !isResource(resource) || !isAction(action)) {
    return { error: "ข้อมูลชุดสิทธิ์ไม่ถูกต้อง" };
  }
  const supabase = await createServerActionSupabaseClient();
  try {
    await setPermissionPresetGrant(supabase, presetId, resource, action, nextGranted);
    revalidatePath("/admin/permissions");
    revalidatePath(`/admin/permissions/presets/${presetId}`);
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถอัปเดตชุดสิทธิ์ได้" };
  }
}

function isResource(value: string): value is Resource {
  return (RESOURCES as readonly string[]).includes(value);
}

function isAction(value: string): value is Action {
  return (ACTIONS as readonly string[]).includes(value);
}

export async function togglePermissionAction(
  _prevState: TogglePermissionState,
  formData: FormData
): Promise<TogglePermissionState> {
  const adminId = formData.get("adminId")?.toString() ?? "";
  const resource = formData.get("resource")?.toString() ?? "";
  const action = formData.get("action")?.toString() ?? "";
  const nextGranted = formData.get("nextGranted")?.toString() === "true";

  if (!adminId || !isResource(resource) || !isAction(action)) {
    return { error: "ข้อมูลสิทธิ์การเข้าถึงไม่ถูกต้อง" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setPermissionGrant(supabase, adminId, resource, action, nextGranted);
    revalidatePath("/admin/permissions");
    revalidatePath(`/admin/permissions/${adminId}`);
    return {};
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "ไม่สามารถอัปเดตสิทธิ์การเข้าถึงได้",
    };
  }
}
