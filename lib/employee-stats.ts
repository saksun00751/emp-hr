import { getHistory, type AttendanceRecord } from "./attendance";
import { getBalance, listRequests, type LeaveBalance, type LeaveRequest } from "./leave";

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

/** Builds the exact monthly payload consumed by the V-Connect statistics screen. */
export function buildEmployeeStats(
  month: string,
  attendance: AttendanceRecord[],
  leaveRequests: LeaveRequest[],
  leaveBalance: LeaveBalance[],
  weeklyTargetHours = DEFAULT_WEEKLY_TARGET_HOURS
): EmployeeStats {
  const { days } = monthRange(month);
  const workDates = [...new Set(attendance.map((record) => record.workDate.slice(0, 10)))].sort();
  const leaveDates = approvedLeaveDates(leaveRequests, month);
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
    leaveDays: leaveDates.length,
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
  const [attendance, leaveRequests, leaveBalance] = await Promise.all([
    getHistory(personId, range),
    listRequests(personId),
    getBalance(personId),
  ]);
  return buildEmployeeStats(month, attendance, leaveRequests, leaveBalance);
}
