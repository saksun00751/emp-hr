import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Clock In/Out photos, stored in the private `attendance-photos` bucket
 * (see the add_attendance_photos migration). Same shape as
 * lib/avatar-storage.ts: objects live under `<person_id>/`, rows hold the
 * object path, and readers get short-lived signed URLs.
 */

const BUCKET = "attendance-photos";
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export class AttendancePhotoError extends Error {
  constructor(
    public readonly code: "invalid_photo" | "photo_not_found",
    message: string
  ) {
    super(message);
    this.name = "AttendancePhotoError";
  }
}

/** Uploads a photo for `personId` and returns its object path. */
export async function uploadAttendancePhoto(personId: string, file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new AttendancePhotoError("invalid_photo", "รองรับเฉพาะรูป JPG, PNG หรือ WEBP");
  }
  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) {
    throw new AttendancePhotoError("invalid_photo", "รูปต้องมีขนาดไม่เกิน 5 MB");
  }

  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${personId}/${crypto.randomUUID()}.${extension}`;

  const { error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);

  return path;
}

const PATH_RE = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp)$/i;

/** True when `path` has the shape this module produces for `personId`. Pure — unit-tested. */
export function isOwnPhotoPath(personId: string, path: string): boolean {
  const m = PATH_RE.exec(path);
  return !!m && m[1].toLowerCase() === personId.toLowerCase();
}

/**
 * Throws unless `path` is a photo this Employee uploaded. Prevents
 * attaching someone else's photo (or an arbitrary storage path) to a record.
 */
export async function assertOwnPhoto(personId: string, path: string): Promise<void> {
  if (!isOwnPhotoPath(personId, path)) {
    throw new AttendancePhotoError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  }
  const [folder, name] = path.split("/");
  const { data, error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .list(folder, { search: name, limit: 1 });
  if (error) throw new Error(error.message);
  if (!data?.some((o) => o.name === name)) {
    throw new AttendancePhotoError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  }
}

/** Signed URL for one path, or null when there is no photo. */
export async function signedPhotoUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await createServiceRoleSupabaseClient()
    .storage.from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถสร้างลิงก์รูปได้");
  return data.signedUrl;
}

/** Signed URLs for many paths in one request (admin list). Missing paths map to null. */
export async function signedPhotoUrls(paths: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => !!p))];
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
