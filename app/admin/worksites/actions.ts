"use server";

import { revalidatePath } from "next/cache";
import {
  createWorksite,
  retireWorksite,
  updateWorksite,
  type CreateWorksiteInput,
} from "@/lib/worksites";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/worksites UI — thin wrappers around
 * lib/worksites.ts, no business logic, same precedent as
 * app/admin/vehicles/actions.ts.
 */

export interface WorksitesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function readWorksiteInput(formData: FormData): CreateWorksiteInput {
  const radiusRaw = formData.get("radiusMeters")?.toString() ?? "";
  const radiusMeters = Number.parseInt(radiusRaw, 10);

  return {
    name: formData.get("name")?.toString().trim() ?? "",
    googleMapsUrl: formData.get("googleMapsUrl")?.toString().trim() ?? "",
    radiusMeters: Number.isFinite(radiusMeters) ? radiusMeters : 0,
    enforceRadius: formData.get("enforceRadius")?.toString() === "yes",
  };
}

export async function createWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const supabase = await createServerActionSupabaseClient();

  try {
    const worksite = await createWorksite(supabase, readWorksiteInput(formData));
    revalidatePath("/admin/worksites");
    return { notice: `เพิ่มไซต์งาน "${worksite.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มไซต์งานได้") };
  }
}

export async function updateWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const worksiteId = formData.get("worksiteId")?.toString() ?? "";
  if (!worksiteId) {
    return { error: "ไม่พบรหัสไซต์งาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateWorksite(supabase, worksiteId, readWorksiteInput(formData));
    revalidatePath("/admin/worksites");
    return { notice: "แก้ไขข้อมูลไซต์งานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขข้อมูลไซต์งานได้") };
  }
}

export async function retireWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const worksiteId = formData.get("worksiteId")?.toString() ?? "";
  if (!worksiteId) {
    return { error: "ไม่พบรหัสไซต์งาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await retireWorksite(supabase, worksiteId);
    revalidatePath("/admin/worksites");
    return { notice: "ปิดใช้งานไซต์งานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถปิดใช้งานไซต์งานได้") };
  }
}
