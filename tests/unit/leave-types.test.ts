import { describe, expect, it } from "vitest";
import { normalizeLeaveTypeName, parseBalanceDays, MAX_BALANCE_DAYS } from "@/lib/leave-types";

describe("normalizeLeaveTypeName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeLeaveTypeName("  ลา   พักร้อน ")).toBe("ลา พักร้อน");
  });

  it("rejects blank names", () => {
    expect(() => normalizeLeaveTypeName("   ")).toThrow("กรุณากรอกชื่อประเภทการลา");
  });

  it("rejects names over 100 characters", () => {
    expect(() => normalizeLeaveTypeName("ก".repeat(101))).toThrow();
  });
});

describe("parseBalanceDays", () => {
  it("accepts whole and half days", () => {
    expect(parseBalanceDays("6")).toBe(6);
    expect(parseBalanceDays("1.5")).toBe(1.5);
    expect(parseBalanceDays(0)).toBe(0);
    expect(parseBalanceDays(String(MAX_BALANCE_DAYS))).toBe(MAX_BALANCE_DAYS);
  });

  it("rejects blank, non-numeric, negative, too large and non-half-day values", () => {
    expect(() => parseBalanceDays("")).toThrow("กรุณากรอกจำนวนวัน");
    expect(() => parseBalanceDays("abc")).toThrow("ตัวเลข");
    expect(() => parseBalanceDays("-1")).toThrow();
    expect(() => parseBalanceDays(String(MAX_BALANCE_DAYS + 1))).toThrow();
    expect(() => parseBalanceDays("1.25")).toThrow("ครึ่งวัน");
  });
});
