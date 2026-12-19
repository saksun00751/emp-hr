/** Yearly leave quota rules. See docs/superpowers/specs/2026-12-19-leave-quota-design.md. */

export const RULES_FROM_YEAR = 2027;

export interface LeaveTier {
  minYears: number;
  days: number;
}

export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

export function serviceYears(startDate: string, asOf: string): number {
  const years = Number(asOf.slice(0, 4)) - Number(startDate.slice(0, 4));
  const beforeAnniversary = asOf.slice(5) < startDate.slice(5);
  return Math.max(0, years - (beforeAnniversary ? 1 : 0));
}

export function tierDays(tiers: LeaveTier[], years: number): number {
  let best: LeaveTier | null = null;
  for (const tier of tiers) {
    if (tier.minYears <= years && (!best || tier.minYears > best.minYears)) best = tier;
  }
  return best?.days ?? 0;
}

export function asOfForYear(year: number, today: string): string {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  return today < first ? first : today > last ? last : today;
}

export function carriedDays(previousRemaining: number | null, cap: number): number {
  return Math.max(0, Math.min(previousRemaining ?? 0, cap));
}

export function leaveYearOf(startDate: string, endDate: string): number {
  if (startDate.slice(0, 4) !== endDate.slice(0, 4)) {
    throw new Error("คำขอลาข้ามปีต้องยื่นแยกเป็นสองคำขอ");
  }
  return Number(startDate.slice(0, 4));
}

export type DayPart = "full" | "am" | "pm";

/** Days a request costs: Sundays and company holidays are free; a half day is 0.5. */
export function countLeaveDays(
  startDate: string,
  endDate: string,
  dayPart: DayPart,
  holidays: ReadonlySet<string>
): number {
  if (dayPart !== "full" && startDate !== endDate) throw new Error("ลาครึ่งวันเลือกได้เฉพาะการลาวันเดียว");
  let days = 0;
  const day = new Date(`${startDate}T00:00:00Z`);
  for (let date = startDate; date <= endDate; date = day.toISOString().slice(0, 10)) {
    if (day.getUTCDay() !== 0 && !holidays.has(date)) days += 1;
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dayPart === "full" ? days : days * 0.5;
}
