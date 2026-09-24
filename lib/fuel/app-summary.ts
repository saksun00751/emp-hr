import { computeConsumption } from "./consumption";

/** One of the caller's own issues in the month, with the odometer that preceded it. */
export interface SummaryRow {
  id: string;
  /** ISO timestamp */
  issuedAt: string;
  depotId: string;
  depotName: string;
  litres: number;
  odometer: number | null;
  /** Latest odometer of the same vehicle before this issue (any employee); null when none. */
  previousOdometer: number | null;
}

export interface MonthSummary {
  totalLitres: number;
  count: number;
  distanceKm: number;
  kmPerLitre: number | null;
  daily: number[];
  byDepot: Array<{ depotId: string; depotName: string; count: number; litres: number }>;
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Monthly totals for the Employee App fuel history. `month` is `YYYY-MM`
 * (Bangkok). Distance comes from `computeConsumption` per issue and only
 * counts issues that have an odometer and a previous one. Pure.
 */
export function buildMonthSummary(month: string, rows: readonly SummaryRow[]): MonthSummary {
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const daily = new Array<number>(daysInMonth).fill(0);
  const depots = new Map<string, { depotId: string; depotName: string; count: number; litres: number }>();

  let totalLitres = 0;
  let distance = 0;
  let distanceLitres = 0;

  for (const row of rows) {
    totalLitres += row.litres;

    const local = new Date(new Date(row.issuedAt).getTime() + BANGKOK_OFFSET_MS);
    if (local.getUTCFullYear() === year && local.getUTCMonth() + 1 === monthNumber) {
      daily[local.getUTCDate() - 1] += row.litres;
    }

    const depot = depots.get(row.depotId) ?? { depotId: row.depotId, depotName: row.depotName, count: 0, litres: 0 };
    depot.count += 1;
    depot.litres += row.litres;
    depots.set(row.depotId, depot);

    const [consumption] = computeConsumption(
      [{ id: row.id, issuedAt: row.issuedAt, litres: row.litres, odometer: row.odometer }],
      row.previousOdometer
    );
    if (consumption.distance !== null) {
      distance += consumption.distance;
      distanceLitres += row.litres;
    }
  }

  const distanceKm = round(distance, 1);
  return {
    totalLitres: round(totalLitres, 2),
    count: rows.length,
    distanceKm,
    kmPerLitre: distanceKm > 0 && distanceLitres > 0 ? round(distanceKm / distanceLitres, 1) : null,
    daily: daily.map((litres) => round(litres, 2)),
    byDepot: [...depots.values()]
      .map((d) => ({ ...d, litres: round(d.litres, 2) }))
      .sort((a, b) => b.litres - a.litres || a.depotName.localeCompare(b.depotName, "th")),
  };
}
