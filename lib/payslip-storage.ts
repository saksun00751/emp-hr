import { createServiceRoleSupabaseClient } from "./supabase/admin";
import type { PayslipFileType } from "./payslip-send";

/** Same shape as lib/leave-attachments.ts's uploadLeaveAttachment. */
const ALLOWED: Record<string, { fileType: PayslipFileType; extension: string; maxBytes: number }> = {
  "application/pdf": { fileType: "pdf", extension: "pdf", maxBytes: 10 * 1024 * 1024 },
  // LINE's image message preview must be <= 1 MB and we reuse one URL for both.
  "image/jpeg": { fileType: "image", extension: "jpg", maxBytes: 1024 * 1024 },
  "image/png": { fileType: "image", extension: "png", maxBytes: 1024 * 1024 },
};

export interface StoredPayslipFile {
  path: string;
  fileType: PayslipFileType;
  mime: string;
  name: string;
}

export async function uploadPayslipFile(personId: string, payPeriod: string, file: File): Promise<StoredPayslipFile> {
  const rule = ALLOWED[file.type];
  if (!rule) {
    throw new Error("รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG");
  }
  if (file.size <= 0) {
    throw new Error("ไฟล์สลิปเงินเดือนว่างเปล่า");
  }
  if (file.size > rule.maxBytes) {
    throw new Error(
      rule.fileType === "pdf"
        ? "ไฟล์ PDF สลิปเงินเดือนต้องมีขนาดไม่เกิน 10 MB"
        : "รูปสลิปเงินเดือนต้องมีขนาดไม่เกิน 1 MB"
    );
  }

  const path = `${personId}/${payPeriod}-${crypto.randomUUID()}.${rule.extension}`;
  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("payslips")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return { path, fileType: rule.fileType, mime: file.type, name: file.name || `payslip.${rule.extension}` };
}
