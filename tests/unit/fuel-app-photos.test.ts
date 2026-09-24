import { describe, expect, it } from "vitest";
import { isOwnFuelPhotoPath } from "@/lib/fuel/app-photos";

const ME = "f75a63c0-1dc0-4bc6-b56c-566fb796b040";
const OTHER = "11111111-2222-3333-4444-555555555555";
const FILE = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("isOwnFuelPhotoPath", () => {
  it("accepts app/<person>/<uuid>.<ext> for the same person", () => {
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.jpg`)).toBe(true);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.png`)).toBe(true);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.webp`)).toBe(true);
  });

  it("compares the person id case-insensitively", () => {
    expect(isOwnFuelPhotoPath(ME.toUpperCase(), `app/${ME}/${FILE}.jpg`)).toBe(true);
    expect(isOwnFuelPhotoPath(ME, `app/${ME.toUpperCase()}/${FILE}.jpg`)).toBe(true);
  });

  it("rejects another person's folder", () => {
    expect(isOwnFuelPhotoPath(ME, `app/${OTHER}/${FILE}.jpg`)).toBe(false);
  });

  it("rejects the wrong extension", () => {
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.pdf`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.gif`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}`)).toBe(false);
  });

  it("rejects traversal and odd shapes", () => {
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/../x.jpg`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/../${OTHER}/${FILE}.jpg`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `${ME}/${FILE}.jpg`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `receipts/2026-09/${FILE}.jpg`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.jpg?x=1`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, `app/${ME}/${FILE}.jpg/`)).toBe(false);
    expect(isOwnFuelPhotoPath(ME, "")).toBe(false);
  });
});
