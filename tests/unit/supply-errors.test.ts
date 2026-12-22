import { describe, expect, it } from "vitest";
import { SupplyError, toSupplyError } from "@/lib/supply-errors";
import { parseLines, parseReason } from "@/lib/supply-input";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

describe("toSupplyError", () => {
  it("names the item and quantities for insufficient stock", () => {
    const err = toSupplyError({ message: "SUPPLY_INSUFFICIENT", details: JSON.stringify({ item_name: "กระดาษ A4", available: 2, requested: 5 }) });
    expect(err).toBeInstanceOf(SupplyError);
    expect((err as SupplyError).code).toBe("insufficient_stock");
    expect(err.message).toContain("กระดาษ A4");
    expect(err.message).toContain("2");
    expect(err.message).toContain("5");
  });

  it("maps the simple codes", () => {
    expect((toSupplyError({ message: "SUPPLY_NOT_PENDING" }) as SupplyError).code).toBe("not_pending");
    expect((toSupplyError({ message: "SUPPLY_NOT_FOUND" }) as SupplyError).code).toBe("not_found");
    expect((toSupplyError({ message: "SUPPLY_ITEM_UNAVAILABLE" }) as SupplyError).code).toBe("item_unavailable");
    expect((toSupplyError({ message: "SUPPLY_INVALID" }) as SupplyError).code).toBe("invalid_request");
    expect((toSupplyError({ message: "SUPPLY_NOTE_REQUIRED" }) as SupplyError).code).toBe("note_required");
    expect((toSupplyError({ message: "SUPPLY_PERSON_NOT_FOUND" }) as SupplyError).code).toBe("person_not_found");
    expect((toSupplyError({ message: "SUPPLY_LOOKUP_INACTIVE" }) as SupplyError).code).toBe("invalid_request");
    expect(toSupplyError({ message: "SUPPLY_LOOKUP_INACTIVE" }).message).toContain("ปิดใช้งาน");
    expect((toSupplyError({ message: "SUPPLY_DUPLICATE_ITEM" }) as SupplyError).code).toBe("invalid_request");
    expect(toSupplyError({ message: "SUPPLY_DUPLICATE_ITEM" }).message).toContain("มีของชื่อนี้อยู่แล้ว");
  });

  it("passes unknown database errors through as plain errors", () => {
    const err = toSupplyError({ message: "boom" });
    expect(err).not.toBeInstanceOf(SupplyError);
    expect(err.message).toBe("boom");
  });
});

describe("parseLines", () => {
  it("accepts integer quantities as numbers or digit strings", () => {
    expect(parseLines([{ item_id: ID_A, qty: 2 }, { item_id: ID_B, qty: "3" }])).toEqual([
      { itemId: ID_A, qty: 2 },
      { itemId: ID_B, qty: 3 },
    ]);
  });

  it.each([
    ["not an array", { item_id: ID_A, qty: 1 }],
    ["empty", []],
    ["bad uuid", [{ item_id: "x", qty: 1 }]],
    ["zero", [{ item_id: ID_A, qty: 0 }]],
    ["fraction", [{ item_id: ID_A, qty: 1.5 }]],
    ["negative", [{ item_id: ID_A, qty: -1 }]],
    ["duplicate item", [{ item_id: ID_A, qty: 1 }, { item_id: ID_A, qty: 2 }]],
    ["too many", Array.from({ length: 31 }, (_, i) => ({ item_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, qty: 1 }))],
  ])("rejects %s", (_name, raw) => {
    expect(() => parseLines(raw)).toThrow(SupplyError);
  });

  it("lower-cases uuids", () => {
    expect(parseLines([{ item_id: ID_A.toUpperCase(), qty: 1 }])).toEqual([{ itemId: ID_A, qty: 1 }]);
  });

  it("allows zero when asked (reduced approvals)", () => {
    expect(parseLines([{ item_id: ID_A, qty: 0 }], { min: 0 })).toEqual([{ itemId: ID_A, qty: 0 }]);
  });
});

describe("parseReason", () => {
  it("trims and requires 1-2000 characters", () => {
    expect(parseReason("  ใช้ในแผนก ")).toBe("ใช้ในแผนก");
    expect(() => parseReason("   ")).toThrow(SupplyError);
    expect(() => parseReason("x".repeat(2001))).toThrow(SupplyError);
    expect(() => parseReason(undefined)).toThrow(SupplyError);
  });
});
