import { createServiceRoleSupabaseClient } from "./supabase/admin";

/** Supply item photos live in the private `supply-photos` bucket; rows keep the object path. */

const BUCKET = "supply-photos";
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_SUPPLY_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const SIGN_CHUNK = 100;

/** Validates and uploads one photo; returns its object path. Throws a Thai message on a bad file. */
export async function uploadSupplyPhoto(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) throw new Error("รองรับเฉพาะรูป JPG, PNG หรือ WEBP");
  if (file.size <= 0 || file.size > MAX_SUPPLY_PHOTO_BYTES) throw new Error("รูปต้องมีขนาดไม่เกิน 5 MB");
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `items/${crypto.randomUUID()}.${extension}`;
  const { error } = await createServiceRoleSupabaseClient().storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Best effort: an orphaned file is harmless, so a failed removal must not fail the caller. */
export async function removeSupplyPhoto(path: string | null | undefined): Promise<void> {
  if (!path) return;
  await createServiceRoleSupabaseClient().storage.from(BUCKET).remove([path]).catch(() => undefined);
}

/** Signed URLs for many paths (chunked). Unknown paths are left out of the map. */
export async function signedSupplyPhotoUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((path): path is string => !!path))];
  const result = new Map<string, string>();
  for (let i = 0; i < unique.length; i += SIGN_CHUNK) {
    const { data, error } = await createServiceRoleSupabaseClient().storage.from(BUCKET).createSignedUrls(unique.slice(i, i + SIGN_CHUNK), SIGNED_URL_TTL_SECONDS);
    if (error) throw new Error(error.message);
    for (const item of data ?? []) if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  }
  return result;
}
