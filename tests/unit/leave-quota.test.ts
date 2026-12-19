import { describe, expect, it } from "vitest";
import { asOfForYear, bangkokToday, carriedDays, countLeaveDays, leaveYearOf, serviceYears, tierDays } from "@/lib/leave-quota";

const tiers = [{ minYears: 3, days: 8 }, { minYears: 1, days: 6 }];

describe("leave quota rules", () => {
  it("counts full years, turning on the anniversary", () => {
    expect(serviceYears("2026-03-15", "2027-03-14")).toBe(0);
    expect(serviceYears("2026-03-15", "2027-03-15")).toBe(1);
    expect(serviceYears("2027-05-01", "2027-01-01")).toBe(0);
  });

  it("picks the highest tier reached, 0 below the first", () => {
    expect(tierDays(tiers, 0)).toBe(0);
    expect(tierDays(tiers, 2)).toBe(6);
    expect(tierDays(tiers, 5)).toBe(8);
    expect(tierDays([], 5)).toBe(0);
  });

  it("clamps today into the leave year", () => {
    expect(asOfForYear(2027, "2026-12-19")).toBe("2027-01-01");
    expect(asOfForYear(2027, "2027-06-10")).toBe("2027-06-10");
    expect(asOfForYear(2027, "2028-02-01")).toBe("2027-12-31");
  });

  it("caps carry-over", () => {
    expect(carriedDays(7, 5)).toBe(5);
    expect(carriedDays(2.5, 5)).toBe(2.5);
    expect(carriedDays(7, 0)).toBe(0);
    expect(carriedDays(null, 5)).toBe(0);
  });

  it("uses the Bangkok date", () => {
    expect(bangkokToday(new Date("2026-12-31T18:00:00Z"))).toBe("2027-01-01");
  });

  it("rejects a request that crosses years", () => {
    expect(leaveYearOf("2027-01-04", "2027-01-05")).toBe(2027);
    expect(() => leaveYearOf("2026-12-31", "2027-01-02")).toThrow("ข้ามปี");
  });
});

describe("countLeaveDays", () => {
  const holidays = new Set(["2027-01-01", "2027-01-05"]);

  it("skips Sundays and company holidays", () => {
    // Fri 1 Jan (holiday), Sat 2, Sun 3, Mon 4, Tue 5 (holiday)
    expect(countLeaveDays("2027-01-01", "2027-01-05", "full", holidays)).toBe(2);
    expect(countLeaveDays("2027-01-03", "2027-01-03", "full", holidays)).toBe(0);
    expect(countLeaveDays("2027-01-04", "2027-01-03", "full", holidays)).toBe(0);
  });

  it("counts a half day as 0.5, on one working date only", () => {
    expect(countLeaveDays("2027-01-04", "2027-01-04", "am", holidays)).toBe(0.5);
    expect(countLeaveDays("2027-01-03", "2027-01-03", "pm", holidays)).toBe(0);
    expect(() => countLeaveDays("2027-01-04", "2027-01-06", "am", holidays)).toThrow("วันเดียว");
  });
});
