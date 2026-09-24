import { serviceRole } from "./access";

const BUCKET = "fuel-attachments";
const ALLOWED = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["application/pdf", "pdf"],
]);

/** Uploads a receipt document, issue photo or transfer photo; returns the storage path. */
export async function uploadFuelAttachment(kind: "receipts" | "issues" | "transfers", file: File): Promise<string> {
  const extension = ALLOWED.get(file.type);
  if (!extension) throw new Error("รองรับเฉพาะไฟล์ JPG, PNG, WEBP หรือ PDF");
  if (file.size <= 0 || file.size > 10 * 1024 * 1024) throw new Error("ไฟล์ต้องมีขนาดไม่เกิน 10 MB");

  const path = `${kind}/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${extension}`;
  const { error } = await serviceRole().storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

/** One-hour signed URL. Callers must check permission for the owning record first. */
export async function signFuelAttachment(path: string): Promise<string> {
  const { data, error } = await serviceRole().storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถเปิดไฟล์ได้");
  return data.signedUrl;
}
