import { describe, expect, it } from "vitest";
import { wholeKm } from "@/lib/fuel/app-issues";

describe("wholeKm", () => {
  it("floors a decimal odometer so the app's integer field can decode it", () => {
    expect(wholeKm(48210.5)).toBe(48210);
    expect(wholeKm(48210.9)).toBe(48210);
  });

  it("keeps whole values and accepts numeric strings from the database", () => {
    expect(wholeKm(48210)).toBe(48210);
    expect(wholeKm("48210.0" as unknown as number)).toBe(48210);
  });

  it("passes null through", () => {
    expect(wholeKm(null)).toBeNull();
  });
});
