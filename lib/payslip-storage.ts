import { createServiceRoleSupabaseClient } from "./supabase/admin";

/** Same shape as lib/leave-attachments.ts's uploadLeaveAttachment / lib/fuel-evidence.ts's uploadFuelEvidence. */
const ALLOWED_TYPES = new Set(["application/pdf"]);

export async function uploadPayslipFile(personId: string, payPeriod: string, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("รองรับเฉพาะไฟล์ PDF");
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error("ไฟล์สลิปเงินเดือนต้องมีขนาดไม่เกิน 10 MB");
  }

  const path = `${personId}/${payPeriod}-${crypto.randomUUID()}.pdf`;
  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("payslips")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return path;
}
