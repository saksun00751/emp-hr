"use server";

import { revalidatePath } from "next/cache";
import {
  createWorksite,
  retireWorksite,
  updateWorksite,
  type CreateWorksiteInput,
} from "@/lib/worksites";
import type { Coordinates } from "@/lib/google-maps-url";
import { resolveShortMapsLink } from "@/lib/google-short-link";
import { requirePermission } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/worksites UI — thin wrappers around
 * lib/worksites.ts, no business logic, same precedent as
 * app/admin/vehicles/actions.ts.
 */

export interface WorksiteActionResult {
  id?: string;
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function saveWorksiteAction(
  id: string | null,
  input: CreateWorksiteInput
): Promise<WorksiteActionResult> {
  const supabase = await createServerActionSupabaseClient();
  // Action arguments are untrusted: coerce before the service validates.
  const fields: CreateWorksiteInput = {
    name: String(input.name ?? ""),
    latitude: Number(input.latitude ?? NaN),
    longitude: Number(input.longitude ?? NaN),
    radiusMeters: Number(input.radiusMeters),
    enforceRadius: input.enforceRadius === true,
  };

  try {
    const worksite = id
      ? await updateWorksite(supabase, id, fields)
      : await createWorksite(supabase, fields);
    revalidatePath("/admin/worksites");
    return {
      id: worksite.id,
      notice: id ? "แก้ไขข้อมูลไซต์งานเรียบร้อยแล้ว" : `เพิ่มไซต์งาน "${worksite.name}" เรียบร้อยแล้ว`,
    };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถบันทึกไซต์งานได้") };
  }
}

export async function retireWorksiteAction(id: string): Promise<WorksiteActionResult> {
  const supabase = await createServerActionSupabaseClient();

  try {
    await retireWorksite(supabase, String(id));
    revalidatePath("/admin/worksites");
    return { notice: "ปิดใช้งานไซต์งานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถปิดใช้งานไซต์งานได้") };
  }
}

export async function resolveShortLinkAction(link: string): Promise<Coordinates | null> {
  const supabase = await createServerActionSupabaseClient();

  try {
    await requirePermission(supabase, "worksites", "create");
  } catch {
    try {
      await requirePermission(supabase, "worksites", "update");
    } catch {
      return null;
    }
  }

  return resolveShortMapsLink(String(link));
}
