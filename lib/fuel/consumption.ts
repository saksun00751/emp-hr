/**
 * Per-vehicle fuel consumption between consecutive Fuel Issues, using the
 * "distance since previous reading ÷ litres at this fill" method. Rows must
 * be sorted by issuedAt ascending. Pure.
 */
export interface ConsumptionInput {
  id: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
}

export interface ConsumptionRow extends ConsumptionInput {
  distance: number | null;
  perLitre: number | null;
  odometerWentBackwards: boolean;
}

export function computeConsumption(
  rows: readonly ConsumptionInput[],
  previousOdometer: number | null
): ConsumptionRow[] {
  let last = previousOdometer;

  return rows.map((row) => {
    if (row.odometer === null) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: false };
    }

    const prior = last;
    last = row.odometer;

    if (prior === null) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: false };
    }

    const distance = row.odometer - prior;
    if (distance < 0) {
      return { ...row, distance: null, perLitre: null, odometerWentBackwards: true };
    }

    const perLitre = row.litres > 0 ? Math.round((distance / row.litres) * 100) / 100 : null;
    return { ...row, distance, perLitre, odometerWentBackwards: false };
  });
}
