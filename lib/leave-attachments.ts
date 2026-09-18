import { createServiceRoleSupabaseClient } from "./supabase/admin";

/** Same shape as lib/fuel-evidence.ts's uploadFuelEvidence, extended to also accept PDFs. */
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export async function uploadLeaveAttachment(personId: string, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("รองรับเฉพาะไฟล์ JPG, PNG, WEBP หรือ PDF");
  }
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error("ไฟล์แนบต้องมีขนาดไม่เกิน 10 MB");
  }

  const extension =
    file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : file.type === "application/pdf"
          ? "pdf"
          : "jpg";
  const path = `${personId}/${crypto.randomUUID()}.${extension}`;

  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("leave-attachments")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return path;
}
