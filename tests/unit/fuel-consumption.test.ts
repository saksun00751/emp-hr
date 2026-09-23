import { describe, expect, it } from "vitest";
import { computeConsumption } from "@/lib/fuel/consumption";

const row = (id: string, litres: number, odometer: number | null) => ({
  id,
  issuedAt: `2026-09-0${id}T08:00:00Z`,
  litres,
  odometer,
});

describe("computeConsumption", () => {
  it("computes distance and km per litre from the previous reading", () => {
    const [a, b] = computeConsumption([row("1", 40, 10_000), row("2", 50, 10_600)], null);
    expect(a).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: false });
    expect(b).toMatchObject({ distance: 600, perLitre: 12, odometerWentBackwards: false });
  });

  it("uses the reading before the range for the first row", () => {
    const [a] = computeConsumption([row("1", 30, 10_450)], 10_000);
    expect(a).toMatchObject({ distance: 450, perLitre: 15 });
  });

  it("flags a backwards odometer and recovers from the new reading", () => {
    const [, b, c] = computeConsumption([row("1", 40, 10_000), row("2", 40, 9_000), row("3", 40, 9_400)], null);
    expect(b).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: true });
    expect(c).toMatchObject({ distance: 400, perLitre: 10 });
  });

  it("skips rows without a reading and keeps the last known one", () => {
    const [, b, c] = computeConsumption([row("1", 40, 10_000), row("2", 20, null), row("3", 40, 10_500)], null);
    expect(b).toMatchObject({ distance: null, perLitre: null, odometerWentBackwards: false });
    expect(c).toMatchObject({ distance: 500, perLitre: 12.5 });
  });

  it("rounds km per litre to two decimals", () => {
    const [, b] = computeConsumption([row("1", 40, 0), row("2", 3, 10)], null);
    expect(b.perLitre).toBe(3.33);
  });
});
