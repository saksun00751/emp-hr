"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { deleteFor, getPreviewUrl, sendOne, upload } from "@/lib/payslips";
import { normalizePayPeriod } from "@/lib/payslip-send";
import type { PushResult } from "@/lib/line";

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function uploadPayslipFileAction(formData: FormData): Promise<{ error?: string }> {
  const personId = formData.get("personId")?.toString() ?? "";
  const file = formData.get("file");
  if (!personId) return { error: "ไม่พบพนักงาน" };
  if (!(file instanceof File) || file.size === 0) return { error: "กรุณาเลือกไฟล์" };
  try {
    const period = normalizePayPeriod(formData.get("month")?.toString() ?? "");
    await upload(await createServerActionSupabaseClient(), personId, period, file);
    revalidatePath("/admin/payslips");
    return {};
  } catch (error) {
    return { error: message(error, "ไม่สามารถอัปโหลดสลิปเงินเดือนได้") };
  }
}

export async function deletePayslipAction(personId: string, month: string): Promise<{ error?: string }> {
  try {
    await deleteFor(await createServerActionSupabaseClient(), personId, month);
    revalidatePath("/admin/payslips");
    return {};
  } catch (error) {
    return { error: message(error, "ไม่สามารถลบสลิปเงินเดือนได้") };
  }
}

export async function previewPayslipAction(personId: string, month: string): Promise<{ url?: string; error?: string }> {
  try {
    const url = await getPreviewUrl(await createServerActionSupabaseClient(), personId, month);
    return url ? { url } : { error: "ไม่พบไฟล์สลิปเงินเดือน" };
  } catch (error) {
    return { error: message(error, "ไม่สามารถเปิดไฟล์ได้") };
  }
}

/** One iteration of the bulk-send loop; the client calls this once per employee. */
export async function sendPayslipAction(personId: string, month: string): Promise<PushResult> {
  try {
    return await sendOne(await createServerActionSupabaseClient(), personId, month);
  } catch (error) {
    return { status: "failed", reason: message(error, "ส่งสลิปเงินเดือนไม่สำเร็จ") };
  }
}
