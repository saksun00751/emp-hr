/** File rules shared by the browser form and the server upload (lib/vehicle-photos.ts). */

export const VEHICLE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_VEHICLE_PHOTO_BYTES = 10 * 1024 * 1024;

/** A Thai message when the file cannot be used as a vehicle photo, else null. */
export function vehiclePhotoProblem(file: { type: string; size: number }): string | null {
  if (!VEHICLE_PHOTO_TYPES.includes(file.type)) return "รองรับเฉพาะรูป JPG, PNG หรือ WEBP";
  if (file.size <= 0 || file.size > MAX_VEHICLE_PHOTO_BYTES) return "รูปต้องมีขนาดไม่เกิน 10 MB";
  return null;
}

/** The file picked in a submitted form. An untouched input still sends an empty File, with or without a name. */
export function chosenPhoto(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null;
}
