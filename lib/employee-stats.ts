import { getHistory, type AttendanceRecord } from "./attendance";
import { getBalance, listRequests, type LeaveBalance, type LeaveRequest } from "./leave";
import { countLeaveDays } from "./leave-quota";
import { holidayDates } from "./holidays";

export const DEFAULT_WEEKLY_TARGET_HOURS = 48;

export class EmployeeStatsError extends Error {
  constructor(
    public readonly code: "invalid_month",
    message: string
  ) {
    super(message);
    this.name = "EmployeeStatsError";
  }
}

export interface EmployeeWeeklyHours {
  week: number;
  hours: number;
}

export interface EmployeeStats {
  month: string;
  workDays: number;
  totalMinutes: number;
  leaveDays: number;
  recordCount: number;
  workDates: string[];
  leaveDates: string[];
  weeklyHours: EmployeeWeeklyHours[];
  weeklyTargetHours: number;
  leaveBalance: LeaveBalance[];
}

/** Validates `YYYY-MM` and returns its inclusive date range. */
export function monthRange(month: string): { from: string; to: string; days: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new EmployeeStatsError("invalid_month", "เดือนต้องอยู่ในรูปแบบ YYYY-MM");

  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, "0")}`, days };
}

function minutesBetween(from: string, to: string | null): number {
  if (!to) return 0;
  return Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60_000));
}

function approvedLeaveDates(requests: LeaveRequest[], month: string): string[] {
  const { from, to } = monthRange(month);
  const dates = new Set<string>();

  for (const request of requests) {
    if (request.status !== "approved" || request.endDate < from || request.startDate > to) continue;
    const start = new Date(`${request.startDate < from ? from : request.startDate}T00:00:00Z`);
    const end = request.endDate > to ? to : request.endDate;
    while (start.toISOString().slice(0, 10) <= end) {
      dates.add(start.toISOString().slice(0, 10));
      start.setUTCDate(start.getUTCDate() + 1);
    }
  }

  return [...dates].sort();
}

/** Working dates on leave, and their total where a half day counts 0.5. */
function leaveInMonth(requests: LeaveRequest[], month: string, holidays: ReadonlySet<string>) {
  const leaveDates = approvedLeaveDates(requests, month).filter(
    (date) => countLeaveDays(date, date, "full", holidays) > 0
  );
  const leaveDays = leaveDates.reduce((total, date) => {
    const covering = requests.filter((r) => r.status === "approved" && r.startDate <= date && r.endDate >= date);
    const share = covering.reduce((sum, r) => sum + (r.dayPart === "full" ? 1 : 0.5), 0);
    return total + Math.min(1, share);
  }, 0);
  return { leaveDates, leaveDays };
}

/** Builds the exact monthly payload consumed by the V-Connect statistics screen. */
export function buildEmployeeStats(
  month: string,
  attendance: AttendanceRecord[],
  leaveRequests: LeaveRequest[],
  leaveBalance: LeaveBalance[],
  weeklyTargetHours = DEFAULT_WEEKLY_TARGET_HOURS,
  holidays: ReadonlySet<string> = new Set()
): EmployeeStats {
  const { days } = monthRange(month);
  const workDates = [...new Set(attendance.map((record) => record.workDate.slice(0, 10)))].sort();
  const { leaveDates, leaveDays } = leaveInMonth(leaveRequests, month, holidays);
  const totalMinutes = attendance.reduce(
    (total, record) => total + minutesBetween(record.clockInAt, record.clockOutAt),
    0
  );

  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, monthNumber - 1, 1));
  const mondayOffset = (firstDay.getUTCDay() + 6) % 7;
  const weekMinutes = Array<number>(Math.ceil((days + mondayOffset) / 7)).fill(0);
  for (const record of attendance) {
    if (!record.clockOutAt) continue;
    const day = Number(record.workDate.slice(8, 10));
    weekMinutes[Math.floor((day - 1 + mondayOffset) / 7)] += minutesBetween(
      record.clockInAt,
      record.clockOutAt
    );
  }

  return {
    month,
    workDays: workDates.length,
    totalMinutes,
    leaveDays,
    recordCount: attendance.length,
    workDates,
    leaveDates,
    weeklyHours: weekMinutes.map((minutes, index) => ({ week: index + 1, hours: Math.floor(minutes / 60) })),
    weeklyTargetHours,
    leaveBalance,
  };
}

export async function getEmployeeStats(personId: string, month: string): Promise<EmployeeStats> {
  const range = monthRange(month);
  const [attendance, leaveRequests, leaveBalance, holidays] = await Promise.all([
    getHistory(personId, range),
    listRequests(personId),
    getBalance(personId),
    holidayDates(range.from, range.to),
  ]);
  return buildEmployeeStats(month, attendance, leaveRequests, leaveBalance, DEFAULT_WEEKLY_TARGET_HOURS, holidays);
}
