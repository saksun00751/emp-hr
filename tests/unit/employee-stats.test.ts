import { describe, expect, it } from "vitest";
import { buildEmployeeStats, monthRange } from "@/lib/employee-stats";
import type { AttendanceRecord } from "@/lib/attendance";
import type { LeaveRequest } from "@/lib/leave";

function attendance(
  id: string,
  workDate: string,
  clockInAt: string,
  clockOutAt: string | null
): AttendanceRecord {
  return {
    id,
    workDate,
    clockInAt,
    clockOutAt,
    worksiteId: "w1",
    worksiteName: "สำนักงานใหญ่",
    clockOutWorksiteId: null,
    clockOutWorksiteName: null,
    clockInPhotoUrl: null,
    clockOutPhotoUrl: null,
  };
}

function leave(startDate: string, endDate: string, status = "approved"): LeaveRequest {
  return {
    id: crypto.randomUUID(),
    leaveTypeId: "l1",
    leaveTypeName: "ลาพักร้อน",
    startDate,
    endDate,
    dayPart: "full",
    days: 1,
    reason: "ทดสอบ",
    attachmentUrl: null,
    status: status as LeaveRequest["status"],
    decisionNote: null,
    decidedAt: null,
    createdAt: "2026-09-01T00:00:00Z",
  };
}

describe("employee statistics", () => {
  it("validates a month and finds its inclusive range", () => {
    expect(monthRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28", days: 28 });
    expect(() => monthRange("2026-13")).toThrow("YYYY-MM");
  });

  it("skips Sundays and holidays and counts a half day as 0.5", () => {
    // 2026-09-04 Fri .. 09-07 Mon, with 09-07 a holiday; 09-09 morning only.
    const half = { ...leave("2026-09-09", "2026-09-09"), dayPart: "am" as const };
    const result = buildEmployeeStats("2026-09", [], [leave("2026-09-04", "2026-09-07"), half], [], 48, new Set(["2026-09-07"]));

    expect(result.leaveDates).toEqual(["2026-09-04", "2026-09-05", "2026-09-09"]);
    expect(result.leaveDays).toBe(2.5);
  });

  it("summarizes real attendance and approved leave for the selected month", () => {
    const result = buildEmployeeStats(
      "2026-09",
      [
        attendance("a1", "2026-09-01", "2026-09-01T01:00:00Z", "2026-09-01T10:30:00Z"),
        attendance("a2", "2026-09-02", "2026-09-02T01:00:00Z", null),
        attendance("a3", "2026-09-08", "2026-09-08T01:00:00Z", "2026-09-08T09:00:00Z"),
      ],
      [leave("2026-08-31", "2026-09-02"), leave("2026-09-10", "2026-09-10", "pending")],
      [{ leaveTypeId: "l1", leaveTypeName: "ลาพักร้อน", remainingDays: 7 }]
    );

    expect(result).toMatchObject({
      workDays: 3,
      totalMinutes: 1_050,
      leaveDays: 2,
      recordCount: 3,
      workDates: ["2026-09-01", "2026-09-02", "2026-09-08"],
      leaveDates: ["2026-09-01", "2026-09-02"],
      weeklyTargetHours: 48,
    });
    expect(result.weeklyHours.map((week) => week.hours)).toEqual([9, 8, 0, 0, 0]);
    expect(result.leaveBalance[0].remainingDays).toBe(7);
  });
});
