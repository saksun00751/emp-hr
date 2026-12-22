import { createServiceRoleSupabaseClient } from "./supabase/admin";

/** Same shape as lib/leave-attachments.ts's uploadLeaveAttachment / lib/payslip-storage.ts's uploadPayslipFile. */
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function uploadAvatarFile(personId: string, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("รองรับเฉพาะไฟล์ JPG, PNG หรือ WEBP");
  }
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    throw new Error("ไฟล์รูปโปรไฟล์ต้องมีขนาดไม่เกิน 5 MB");
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${personId}/${crypto.randomUUID()}.${extension}`;

  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("avatars")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return path;
}

/** Signed URLs (1 hour) for many avatars in one request. Best effort: a failure shows placeholders instead of breaking the list. */
export async function signedAvatarUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((path): path is string => !!path))];
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const { data } = await createServiceRoleSupabaseClient().storage.from("avatars").createSignedUrls(unique, 60 * 60);
  for (const item of data ?? []) if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  return result;
}
