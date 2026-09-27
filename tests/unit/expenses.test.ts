import { describe, expect, it } from "vitest";
import { normalizeExpenseCategoryName } from "@/lib/expense-categories";
import { ExpenseError, parseExpenseAmount, parseExpenseDate, parseSubmitInput } from "@/lib/expenses";

const CATEGORY_ID = "3f2b8c1e-8d54-4b0e-9d7a-1f6a2b3c4d5e";
const TODAY = "2026-09-24";
const valid = { categoryId: CATEGORY_ID, description: "ค่าแท็กซี่ไปหน้างาน", amount: "1,200", photoPaths: ["p/a.jpg"] };

describe("normalizeExpenseCategoryName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeExpenseCategoryName("  ค่า   เดินทาง ")).toBe("ค่า เดินทาง");
  });
  it("rejects blank and over-long names", () => {
    expect(() => normalizeExpenseCategoryName("  ")).toThrow("กรุณากรอกชื่อหมวดค่าใช้จ่าย");
    expect(() => normalizeExpenseCategoryName("ก".repeat(101))).toThrow();
  });
});

describe("parseExpenseAmount", () => {
  it("accepts commas and rounds to satang", () => {
    expect(parseExpenseAmount("1,234.567")).toBe(1234.57);
    expect(parseExpenseAmount(50)).toBe(50);
  });
  it("requires a positive number", () => {
    for (const bad of [null, "", "abc", 0, "-5", 100_000_000]) expect(() => parseExpenseAmount(bad)).toThrow(ExpenseError);
  });
});

describe("parseExpenseDate", () => {
  it("defaults to today, accepts past dates, rejects future and invalid", () => {
    expect(parseExpenseDate("", TODAY)).toBe(TODAY);
    expect(parseExpenseDate("2026-09-01", TODAY)).toBe("2026-09-01");
    expect(() => parseExpenseDate("2026-09-25", TODAY)).toThrow("ไม่เกินวันนี้");
    expect(() => parseExpenseDate("2026-02-30", TODAY)).toThrow("ไม่ถูกต้อง");
  });
});

describe("parseSubmitInput", () => {
  it("normalises a valid submission", () => {
    expect(parseSubmitInput(valid, TODAY)).toEqual({
      description: "ค่าแท็กซี่ไปหน้างาน",
      photoPaths: ["p/a.jpg"],
      expenseDate: TODAY,
      amount: 1200,
    });
  });
  it("requires at least one photo and at most six", () => {
    expect(() => parseSubmitInput({ ...valid, photoPaths: [] }, TODAY)).toThrow("อย่างน้อย 1 รูป");
    expect(() => parseSubmitInput({ ...valid, photoPaths: undefined }, TODAY)).toThrow("อย่างน้อย 1 รูป");
    expect(() => parseSubmitInput({ ...valid, photoPaths: ["1", "2", "3", "4", "5", "6", "7"] }, TODAY)).toThrow("สูงสุด 6 รูป");
  });
  it("rejects a bad category, blank description and bad client id", () => {
    expect(() => parseSubmitInput({ ...valid, categoryId: "x" }, TODAY)).toThrow("หมวดค่าใช้จ่าย");
    expect(() => parseSubmitInput({ ...valid, description: " " }, TODAY)).toThrow("รายละเอียด");
    expect(() => parseSubmitInput({ ...valid, clientRequestId: "nope" }, TODAY)).toThrow("client_request_id");
  });
});
