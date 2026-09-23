import { describe, expect, it } from "vitest";
import { bangkokDayRange, bangkokMonthRange, defaultDayRange, isMonth, isYmd } from "@/lib/fuel/dates";

describe("fuel dates", () => {
  it("turns an inclusive Bangkok day range into half-open ISO bounds", () => {
    expect(bangkokDayRange("2026-09-01", "2026-09-30")).toEqual({
      fromIso: "2026-08-31T17:00:00.000Z",
      toIso: "2026-09-30T17:00:00.000Z",
    });
  });

  it("turns a month into ISO bounds", () => {
    expect(bangkokMonthRange("2026-12")).toEqual({
      fromIso: "2026-11-30T17:00:00.000Z",
      toIso: "2026-12-31T17:00:00.000Z",
    });
  });

  it("defaults to the last 30 days ending today", () => {
    expect(defaultDayRange("2026-09-24")).toEqual({ from: "2026-08-26", to: "2026-09-24" });
  });

  it("validates formats", () => {
    expect(isYmd("2026-02-30")).toBe(false);
    expect(isYmd("2026-02-28")).toBe(true);
    expect(isMonth("2026-13")).toBe(false);
    expect(isMonth("2026-09")).toBe(true);
  });
});
