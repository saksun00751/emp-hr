import { isOwnPhotoPath } from "./attendance-photos";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Expense Claim photos, stored in the private `expense-photos` bucket. Same
 * shape as lib/attendance-photos.ts: objects live under `<person_id>/`, rows
 * hold object paths, readers get short-lived signed URLs.
 */

const BUCKET = "expense-photos";
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_EXPENSE_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_EXPENSE_PHOTOS = 6;
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export class ExpensePhotoError extends Error {
  constructor(
    public readonly code: "invalid_photo" | "photo_not_found",
    message: string
  ) {
    super(message);
    this.name = "ExpensePhotoError";
  }
}

/** Uploads a photo for `personId` and returns its object path. */
export async function uploadExpensePhoto(personId: string, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new ExpensePhotoError("invalid_photo", "รองรับเฉพาะรูป JPG, PNG หรือ WEBP");
  }
  if (file.size <= 0 || file.size > MAX_EXPENSE_PHOTO_BYTES) {
    throw new ExpensePhotoError("invalid_photo", "รูปต้องมีขนาดไม่เกิน 5 MB");
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${personId}/${crypto.randomUUID()}.${extension}`;

  const { error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Throws unless every path is a photo this Employee uploaded to the expense bucket. */
export async function assertOwnExpensePhotos(personId: string, paths: string[]): Promise<void> {
  const storage = createServiceRoleSupabaseClient().storage.from(BUCKET);
  for (const path of paths) {
    const missing = () => new ExpensePhotoError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
    if (!isOwnPhotoPath(personId, path)) throw missing();
    const [folder, name] = path.split("/");
    const { data, error } = await storage.list(folder, { search: name, limit: 1 });
    if (error) throw new Error(error.message);
    if (!data?.some((o) => o.name === name)) throw missing();
  }
}

/** Signed URLs for many paths in one request. Unknown paths are left out of the map. */
export async function signedExpensePhotoUrls(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths)];
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const { data, error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
  if (error) throw new Error(error.message);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  }
  return result;
}
