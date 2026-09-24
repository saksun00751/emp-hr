import { describe, expect, it } from "vitest";
import { isCatalogKind, normalizeCatalogName } from "@/lib/vehicle-catalog";

describe("normalizeCatalogName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeCatalogName("  D  Max ", "model")).toBe("D Max");
  });

  it("rejects a blank name with the kind in the message", () => {
    expect(() => normalizeCatalogName("   ", "brand")).toThrow("กรุณากรอกชื่อยี่ห้อรถ");
    expect(() => normalizeCatalogName("", "type")).toThrow("กรุณากรอกชื่อประเภทรถ");
  });

  it("rejects names over 100 characters", () => {
    expect(() => normalizeCatalogName("ก".repeat(101), "model")).toThrow("ยาวเกินไป");
  });
});

describe("isCatalogKind", () => {
  it("accepts only the three kinds", () => {
    expect(isCatalogKind("type")).toBe(true);
    expect(isCatalogKind("brand")).toBe(true);
    expect(isCatalogKind("model")).toBe(true);
    expect(isCatalogKind("vehicles")).toBe(false);
    expect(isCatalogKind(null)).toBe(false);
  });
});
