import { describe, expect, it } from "vitest";
import { chosenPhoto, MAX_VEHICLE_PHOTO_BYTES, vehiclePhotoProblem } from "@/lib/vehicle-photo-rules";

describe("vehiclePhotoProblem", () => {
  it("accepts JPG, PNG and WEBP up to 10 MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(vehiclePhotoProblem({ type, size: MAX_VEHICLE_PHOTO_BYTES })).toBeNull();
    }
    expect(MAX_VEHICLE_PHOTO_BYTES).toBe(10 * 1024 * 1024);
  });

  it("rejects other types", () => {
    expect(vehiclePhotoProblem({ type: "image/gif", size: 1 })).toBe("รองรับเฉพาะรูป JPG, PNG หรือ WEBP");
  });

  it("rejects empty and oversized files", () => {
    const message = "รูปต้องมีขนาดไม่เกิน 10 MB";
    expect(vehiclePhotoProblem({ type: "image/png", size: 0 })).toBe(message);
    expect(vehiclePhotoProblem({ type: "image/png", size: MAX_VEHICLE_PHOTO_BYTES + 1 })).toBe(message);
  });
});

describe("chosenPhoto", () => {
  it("treats the empty file of an untouched input as no photo, whatever it is named", () => {
    for (const name of ["", "blob", "undefined"]) {
      expect(chosenPhoto(new File([], name, { type: "application/octet-stream" }))).toBeNull();
    }
    expect(chosenPhoto(null)).toBeNull();
  });

  it("returns a file that has content", () => {
    const file = new File([new Uint8Array([1])], "car.png", { type: "image/png" });
    expect(chosenPhoto(file)).toBe(file);
  });
});
