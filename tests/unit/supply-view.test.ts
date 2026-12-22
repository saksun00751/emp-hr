import { describe, expect, it } from "vitest";
import { classifyStock, isOldestFirst } from "@/lib/supply-view";

describe("classifyStock", () => {
  it.each([
    [0, 0, "out"],
    [-1, 5, "out"],
    [3, 5, "low"],
    [5, 5, "low"],
    [6, 5, "ok"],
    [1, 0, "ok"],
  ])("balance %i with threshold %i is %s", (balance, threshold, expected) => {
    expect(classifyStock(balance, threshold)).toBe(expected);
  });
});

describe("isOldestFirst", () => {
  it("shows pending requests oldest first and everything else newest first", () => {
    expect(isOldestFirst("pending")).toBe(true);
    expect(isOldestFirst("approved")).toBe(false);
    expect(isOldestFirst("rejected")).toBe(false);
    expect(isOldestFirst("cancelled")).toBe(false);
    expect(isOldestFirst(null)).toBe(false);
  });
});
