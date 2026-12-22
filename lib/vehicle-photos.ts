import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { vehiclePhotoProblem } from "./vehicle-photo-rules";

/** Vehicle photos live in the private `vehicle-photos` bucket; rows keep the object path. */

const BUCKET = "vehicle-photos";
const SIGNED_URL_TTL_SECONDS = 60 * 60;

/** Validates and uploads one photo; returns its object path. Throws a Thai message on a bad file. */
export async function uploadVehiclePhoto(file: File): Promise<string> {
  const problem = vehiclePhotoProblem(file);
  if (problem) throw new Error(problem);
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `vehicles/${crypto.randomUUID()}.${extension}`;
  const { error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** Best effort: an orphaned file is harmless, so a failed removal must not fail the caller. */
export async function removeVehiclePhoto(path: string | null | undefined): Promise<void> {
  if (!path) return;
  await createServiceRoleSupabaseClient().storage.from(BUCKET).remove([path]).catch(() => undefined);
}

/** Signed URLs for many paths in one request. Unknown paths are left out of the map. */
export async function signedVehiclePhotoUrls(paths: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((path): path is string => !!path))];
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const { data, error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
  if (error) throw new Error(error.message);
  for (const item of data ?? []) if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  return result;
}
