import { serviceRole } from "./access";
import { AppFuelError } from "./app-errors";

/**
 * Evidence photos uploaded by the Employee App, in the private
 * `fuel-attachments` bucket under `app/<person_id>/<uuid>.<ext>`.
 */
const BUCKET = "fuel-attachments";
const ALLOWED_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
export const MAX_FUEL_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_TTL_SECONDS = 60 * 60;

const PATH_RE = /^app\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp)$/i;

/** True when `path` has the shape `uploadFuelAppPhoto` produces for `personId`. Pure, unit-tested. */
export function isOwnFuelPhotoPath(personId: string, path: string): boolean {
  const m = PATH_RE.exec(path);
  return !!m && m[1].toLowerCase() === personId.toLowerCase();
}

export async function uploadFuelAppPhoto(personId: string, file: File): Promise<string> {
  const extension = ALLOWED_TYPES.get(file.type);
  if (!extension) throw new AppFuelError("invalid_photo", "รองรับเฉพาะรูป JPG, PNG หรือ WEBP");
  if (file.size <= 0 || file.size > MAX_FUEL_PHOTO_BYTES) {
    throw new AppFuelError("invalid_photo", "รูปต้องมีขนาดไม่เกิน 5 MB");
  }

  const path = `app/${personId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await serviceRole().storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

/** Throws `photo_not_found` unless `path` is a photo this person uploaded and that exists in storage. */
export async function assertOwnFuelPhoto(personId: string, path: string): Promise<void> {
  const notFound = () => new AppFuelError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  if (!isOwnFuelPhotoPath(personId, path)) throw notFound();

  const [prefix, folder, name] = path.split("/");
  const { data, error } = await serviceRole().storage.from(BUCKET).list(`${prefix}/${folder}`, { search: name, limit: 1 });
  if (error) throw new Error(error.message);
  if (!data?.some((o) => o.name === name)) throw notFound();
}

export async function signFuelAppPhoto(path: string): Promise<string> {
  const { data, error } = await serviceRole().storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถสร้างลิงก์รูปได้");
  return data.signedUrl;
}

/** Signed URLs for many paths; a path that cannot be signed maps to nothing. */
export async function signFuelAppPhotos(paths: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths)];
  const result = new Map<string, string>();
  if (unique.length === 0) return result;
  const { data, error } = await serviceRole().storage.from(BUCKET).createSignedUrls(unique, SIGNED_URL_TTL_SECONDS);
  if (error) throw new Error(error.message);
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  }
  return result;
}
