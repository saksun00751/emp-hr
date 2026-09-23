/**
 * Fuel screens filter by Bangkok calendar days/months; the DB stores
 * timestamptz. These convert to half-open ISO bounds [fromIso, toIso). Pure.
 */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM = /^(\d{4})-(\d{2})$/;

export function isYmd(value: string): boolean {
  const m = YMD.exec(value);
  if (!m) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isMonth(value: string): boolean {
  const m = YM.exec(value);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function bangkokMidnightIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00+07:00`).toISOString();
}

/** Inclusive Bangkok days `from`..`to`. */
export function bangkokDayRange(from: string, to: string) {
  return { fromIso: bangkokMidnightIso(from), toIso: bangkokMidnightIso(addDays(to, 1)) };
}

/** `month` is `YYYY-MM`. */
export function bangkokMonthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { fromIso: bangkokMidnightIso(`${month}-01`), toIso: bangkokMidnightIso(`${next}-01`) };
}

export function defaultDayRange(today: string) {
  return { from: addDays(today, -29), to: today };
}
