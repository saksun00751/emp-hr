import { describe, expect, it } from "vitest";
import { summarizeYearRepairs } from "@/lib/my-vehicle";

const row = (repair_date: string, status: string, cost: number | string) => ({ repair_date, status, cost });

describe("summarizeYearRepairs", () => {
  it("counts and sums only approved repairs dated in the given year", () => {
    const rows = [
      row("2026-01-05", "approved", 450),
      row("2026-09-08", "approved", "1,850.50".replace(",", "")),
      row("2026-03-01", "pending", 999),
      row("2026-04-01", "rejected", 999),
      row("2026-05-01", "cancelled", 999),
      row("2025-12-31", "approved", 5000),
    ];
    expect(summarizeYearRepairs(rows, "2026")).toEqual({ yearCount: 2, yearCost: 2300.5 });
  });

  it("returns zeros when nothing qualifies", () => {
    expect(summarizeYearRepairs([], "2026")).toEqual({ yearCount: 0, yearCost: 0 });
    expect(summarizeYearRepairs([row("2025-06-01", "approved", 100)], "2026")).toEqual({ yearCount: 0, yearCost: 0 });
  });

  it("rounds to satang so float noise does not leak", () => {
    const rows = [row("2026-02-01", "approved", 0.1), row("2026-02-02", "approved", 0.2)];
    expect(summarizeYearRepairs(rows, "2026").yearCost).toBe(0.3);
  });
});
