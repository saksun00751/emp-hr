"use server";

import { revalidatePath } from "next/cache";
import {
  ACTIONS,
  RESOURCES,
  setPermissionGrant,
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
    return { error: "Invalid permission cell." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setPermissionGrant(supabase, adminId, resource, action, nextGranted);
    revalidatePath("/admin/permissions");
    return {};
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not update the grant.",
    };
  }
}
