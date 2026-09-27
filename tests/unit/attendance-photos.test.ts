import { describe, expect, it } from "vitest";
import { isOwnPhotoPath } from "@/lib/attendance-photos";

const ME = "f75a63c0-1dc0-4bc6-b56c-566fb796b040";
const OTHER = "11111111-2222-3333-4444-555555555555";
const FILE = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("isOwnPhotoPath", () => {
  it("accepts paths this module produces for the same person", () => {
    expect(isOwnPhotoPath(ME, `${ME}/${FILE}.jpg`)).toBe(true);
    expect(isOwnPhotoPath(ME, `${ME}/${FILE}.webp`)).toBe(true);
  });

  it("rejects another person's folder, traversal, and odd shapes", () => {
    expect(isOwnPhotoPath(ME, `${OTHER}/${FILE}.jpg`)).toBe(false);
    expect(isOwnPhotoPath(ME, `${ME}/../${OTHER}/${FILE}.jpg`)).toBe(false);
    expect(isOwnPhotoPath(ME, `${ME}/${FILE}.pdf`)).toBe(false);
    expect(isOwnPhotoPath(ME, `${ME}/${FILE}.jpg?x=1`)).toBe(false);
    expect(isOwnPhotoPath(ME, "")).toBe(false);
  });
});
