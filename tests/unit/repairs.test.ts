import { describe, expect, it } from "vitest";
import { normalizeRepairTypeName, parseSortOrder } from "@/lib/repair-types";
import { bangkokToday, parseCost, parseRepairDate, parseRequestedCost, parseSubmitInput, RepairError } from "@/lib/repairs";

const TYPE_ID = "3f2b8c1e-8d54-4b0e-9d7a-1f6a2b3c4d5e";
const TODAY = "2026-09-24";
const valid = { repairTypeId: TYPE_ID, itemName: "รถขุด PC200", description: "ไฮดรอลิกรั่ว", cost: "1,200" };

describe("normalizeRepairTypeName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeRepairTypeName("  รถ   ขุด ")).toBe("รถ ขุด");
  });
  it("rejects blank and over-long names", () => {
    expect(() => normalizeRepairTypeName("  ")).toThrow("กรุณากรอกชื่อประเภทการซ่อม");
    expect(() => normalizeRepairTypeName("ก".repeat(101))).toThrow();
  });
});

describe("parseSortOrder", () => {
  it("treats blank as unset and accepts whole numbers", () => {
    expect(parseSortOrder("")).toBeNull();
    expect(parseSortOrder(null)).toBeNull();
    expect(parseSortOrder("20")).toBe(20);
  });
  it("rejects negatives, fractions and huge values", () => {
    expect(() => parseSortOrder("-1")).toThrow();
    expect(() => parseSortOrder("1.5")).toThrow();
    expect(() => parseSortOrder("10000")).toThrow();
  });
});

describe("parseCost", () => {
  it("parses baht with commas and rounds to satang", () => {
    expect(parseCost("1,250.5")).toBe(1250.5);
    expect(parseCost("0")).toBe(0);
    expect(parseCost("")).toBeNull();
  });
  it("rejects garbage and negatives", () => {
    expect(() => parseCost("abc")).toThrow(RepairError);
    expect(() => parseCost("-5")).toThrow(RepairError);
  });
});

describe("parseRepairDate", () => {
  it("defaults to today and accepts today or earlier", () => {
    expect(parseRepairDate("", TODAY)).toBe(TODAY);
    expect(parseRepairDate(null, TODAY)).toBe(TODAY);
    expect(parseRepairDate("2026-09-01", TODAY)).toBe("2026-09-01");
    expect(parseRepairDate(TODAY, TODAY)).toBe(TODAY);
  });
  it("rejects future, malformed and impossible dates", () => {
    expect(() => parseRepairDate("2026-09-25", TODAY)).toThrow("ไม่เกินวันนี้");
    expect(() => parseRepairDate("24/09/2026", TODAY)).toThrow("ไม่ถูกต้อง");
    expect(() => parseRepairDate("2026-02-30", TODAY)).toThrow("ไม่ถูกต้อง");
  });
  it("bangkokToday rolls over at Bangkok midnight", () => {
    expect(bangkokToday(new Date("2026-09-23T17:30:00Z"))).toBe("2026-09-24");
    expect(bangkokToday(new Date("2026-09-23T16:59:00Z"))).toBe("2026-09-23");
  });
});

describe("parseSubmitInput", () => {
  it("accepts a minimal valid submission", () => {
    expect(parseSubmitInput(valid, TODAY)).toEqual({ description: "ไฮดรอลิกรั่ว", itemName: "รถขุด PC200", photoPaths: [], repairDate: TODAY, cost: 1200 });
  });
  it("needs a vehicle or an item name", () => {
    expect(() => parseSubmitInput({ ...valid, itemName: "  " }, TODAY)).toThrow("อุปกรณ์");
    expect(() => parseSubmitInput({ ...valid, itemName: "", vehicleId: TYPE_ID }, TODAY)).not.toThrow();
    expect(() => parseSubmitInput({ ...valid, vehicleId: "x" }, TODAY)).toThrow("รถ");
  });
  it("requires a cost above zero", () => {
    expect(parseSubmitInput({ ...valid, cost: 450.5 }, TODAY).cost).toBe(450.5);
    expect(() => parseSubmitInput({ ...valid, cost: "" }, TODAY)).toThrow("ระบุค่าใช้จ่าย");
    expect(() => parseSubmitInput({ ...valid, cost: null }, TODAY)).toThrow("ระบุค่าใช้จ่าย");
    expect(() => parseSubmitInput({ ...valid, cost: "0" }, TODAY)).toThrow("มากกว่า 0");
    expect(() => parseSubmitInput({ ...valid, cost: "abc" }, TODAY)).toThrow(RepairError);
  });
  it("rejects blank description and bad type id", () => {
    expect(() => parseSubmitInput({ ...valid, description: "  " }, TODAY)).toThrow("อาการ");
    expect(() => parseSubmitInput({ ...valid, repairTypeId: "x" }, TODAY)).toThrow("ประเภทการซ่อม");
  });
  it("caps photos at 6 (after de-duplication)", () => {
    const paths = Array.from({ length: 7 }, (_, i) => `p${i}`);
    expect(() => parseSubmitInput({ ...valid, photoPaths: paths }, TODAY)).toThrow("6");
    expect(parseSubmitInput({ ...valid, photoPaths: ["a", "a"] }, TODAY).photoPaths).toEqual(["a"]);
  });
});

describe("parseRequestedCost", () => {
  it("is the required, positive form of parseCost", () => {
    expect(parseRequestedCost("450")).toBe(450);
    expect(() => parseRequestedCost(undefined)).toThrow(RepairError);
    expect(() => parseRequestedCost(0)).toThrow(RepairError);
  });
});
