import { describe, expect, it } from "vitest";
import { buildMonthSummary, type SummaryRow } from "@/lib/fuel/app-summary";

const row = (overrides: Partial<SummaryRow> = {}): SummaryRow => ({
  id: crypto.randomUUID(),
  issuedAt: "2026-09-10T03:00:00.000Z",
  depotId: "depot-a",
  depotName: "คลัง A",
  litres: 40,
  odometer: null,
  previousOdometer: null,
  ...overrides,
});

describe("buildMonthSummary", () => {
  it("handles an empty month", () => {
    const s = buildMonthSummary("2026-09", []);
    expect(s).toEqual({ totalLitres: 0, count: 0, distanceKm: 0, kmPerLitre: null, daily: new Array(30).fill(0), byDepot: [] });
  });

  it("gives no distance when no issue has an odometer", () => {
    const s = buildMonthSummary("2026-09", [row(), row({ litres: 10 })]);
    expect(s).toMatchObject({ totalLitres: 50, count: 2, distanceKm: 0, kmPerLitre: null });
  });

  it("gives no distance for an odometer without a previous one", () => {
    const s = buildMonthSummary("2026-09", [row({ odometer: 1000, previousOdometer: null })]);
    expect(s).toMatchObject({ distanceKm: 0, kmPerLitre: null });
  });

  it("sums distance across vehicles and divides by the litres of those issues only", () => {
    const s = buildMonthSummary("2026-09", [
      row({ litres: 40, odometer: 1400, previousOdometer: 1000 }), // 400 km
      row({ litres: 20, odometer: 5150, previousOdometer: 5000 }), // 150 km
      row({ litres: 100, odometer: 900, previousOdometer: null }), // excluded from the ratio
    ]);
    expect(s.totalLitres).toBe(160);
    expect(s.distanceKm).toBe(550);
    expect(s.kmPerLitre).toBe(9.2); // 550 / 60
  });

  it("ignores an odometer that went backwards", () => {
    const s = buildMonthSummary("2026-09", [row({ odometer: 900, previousOdometer: 1000 })]);
    expect(s).toMatchObject({ distanceKm: 0, kmPerLitre: null });
  });

  it("returns null kmPerLitre when the distance is 0", () => {
    const s = buildMonthSummary("2026-09", [row({ odometer: 1000, previousOdometer: 1000 })]);
    expect(s).toMatchObject({ distanceKm: 0, kmPerLitre: null });
  });

  it("rounds litres to 2 places and km/L to 1", () => {
    const s = buildMonthSummary("2026-09", [
      row({ litres: 10.005, odometer: 1100, previousOdometer: 1000 }),
      row({ litres: 20.111, odometer: 1300, previousOdometer: 1200 }),
    ]);
    expect(s.totalLitres).toBe(30.12);
    expect(s.kmPerLitre).toBe(6.6); // 200 / 30.116
  });

  it("has one daily entry per calendar day", () => {
    expect(buildMonthSummary("2026-02", []).daily).toHaveLength(28);
    expect(buildMonthSummary("2028-02", []).daily).toHaveLength(29);
    expect(buildMonthSummary("2026-04", []).daily).toHaveLength(30);
    expect(buildMonthSummary("2026-01", []).daily).toHaveLength(31);
  });

  it("buckets by Bangkok day", () => {
    const s = buildMonthSummary("2026-09", [
      row({ issuedAt: "2026-09-09T17:30:00.000Z", litres: 5 }), // 10 Sep 00:30 Bangkok
      row({ issuedAt: "2026-09-10T16:59:00.000Z", litres: 7 }), // 10 Sep 23:59 Bangkok
      row({ issuedAt: "2026-09-30T17:00:00.000Z", litres: 9 }), // 1 Oct Bangkok, outside the month
    ]);
    expect(s.daily[9]).toBe(12);
    expect(s.daily.reduce((a, b) => a + b, 0)).toBe(12);
  });

  it("groups by depot, biggest first", () => {
    const s = buildMonthSummary("2026-09", [
      row({ depotId: "a", depotName: "A", litres: 10 }),
      row({ depotId: "b", depotName: "B", litres: 30 }),
      row({ depotId: "a", depotName: "A", litres: 15 }),
    ]);
    expect(s.byDepot).toEqual([
      { depotId: "b", depotName: "B", count: 1, litres: 30 },
      { depotId: "a", depotName: "A", count: 2, litres: 25 },
    ]);
  });
});
