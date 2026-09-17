/**
 * Company Vehicles spec: how many days out the tax-sticker/พรบ expiry
 * warning fires — a visual highlight only, not a notification (see
 * spec.md's Out of Scope).
 */
export const EXPIRY_WARNING_DAYS = 30;

/**
 * True when `dateString` (an ISO date, e.g. `vehicles.tax_expiry_date`) is
 * already past, or within `EXPIRY_WARNING_DAYS` of `today`. `null` (no
 * expiry date on file) is never a warning — there's nothing to warn about.
 */
export function isExpiringSoonOrPast(
  dateString: string | null,
  today: Date = new Date()
): boolean {
  if (!dateString) {
    return false;
  }

  const target = new Date(dateString);
  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntil = Math.round((target.getTime() - today.getTime()) / msPerDay);

  return daysUntil <= EXPIRY_WARNING_DAYS;
}
