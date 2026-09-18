import { describe, expect, it } from "vitest";
import { bangkokDate, distanceMeters } from "@/lib/attendance-geo";

describe("distanceMeters", () => {
  it("is zero for identical coordinates", () => {
    const point = { latitude: 13.7563, longitude: 100.5018 };
    expect(distanceMeters(point, point)).toBeCloseTo(0, 3);
  });

  it("matches a known distance (Bangkok Victory Monument to Siam Paragon, ~4.6km)", () => {
    const victoryMonument = { latitude: 13.7649, longitude: 100.5382 };
    const siamParagon = { latitude: 13.7462, longitude: 100.5347 };

    const distance = distanceMeters(victoryMonument, siamParagon);

    expect(distance).toBeGreaterThan(2000);
    expect(distance).toBeLessThan(2400);
  });

  it("is symmetric", () => {
    const a = { latitude: 13.7563, longitude: 100.5018 };
    const b = { latitude: 13.7649, longitude: 100.5382 };
    expect(distanceMeters(a, b)).toBeCloseTo(distanceMeters(b, a), 6);
  });

  it("scales roughly linearly for small offsets (~111m per 0.001° latitude)", () => {
    const a = { latitude: 13.7563, longitude: 100.5018 };
    const b = { latitude: 13.7573, longitude: 100.5018 };
    const distance = distanceMeters(a, b);
    expect(distance).toBeGreaterThan(100);
    expect(distance).toBeLessThan(120);
  });
});

describe("bangkokDate", () => {
  it("formats as YYYY-MM-DD", () => {
    const date = bangkokDate(new Date("2026-09-18T12:00:00Z"));
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("rolls over to the next Bangkok-local day for a late-UTC instant (UTC+7)", () => {
    // 18:00 UTC on the 17th is 01:00 on the 18th in Bangkok (UTC+7).
    const date = bangkokDate(new Date("2026-09-17T18:00:00Z"));
    expect(date).toBe("2026-09-18");
  });

  it("stays on the same Bangkok-local day for an early-UTC instant", () => {
    // 01:00 UTC on the 18th is 08:00 on the 18th in Bangkok.
    const date = bangkokDate(new Date("2026-09-18T01:00:00Z"));
    expect(date).toBe("2026-09-18");
  });
});
