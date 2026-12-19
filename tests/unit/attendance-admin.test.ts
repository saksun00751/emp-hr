import { describe, expect, it } from "vitest";
import {
  MAX_RANGE_DAYS,
  bangkokLocalToIso,
  formatHoursMinutes,
  isoToBangkokLocal,
  validateCorrection,
  normalizeAttendanceFilter,
  summarizeAttendance,
  workedMinutes,
  type AdminAttendanceRow,
} from "@/lib/attendance-admin";

const TODAY = "2026-09-23";

describe("normalizeAttendanceFilter", () => {
  it("defaults to today", () => {
    expect(normalizeAttendanceFilter({}, TODAY)).toEqual({
      from: TODAY, to: TODAY, personId: null, worksiteId: null, status: "all",
    });
  });

  it("keeps a valid range and swaps a reversed one", () => {
    expect(normalizeAttendanceFilter({ from: "2026-09-10", to: "2026-09-12" }, TODAY)).toMatchObject({ from: "2026-09-10", to: "2026-09-12" });
    expect(normalizeAttendanceFilter({ from: "2026-09-12", to: "2026-09-10" }, TODAY)).toMatchObject({ from: "2026-09-10", to: "2026-09-12" });
  });

  it("rejects malformed and impossible dates", () => {
    expect(normalizeAttendanceFilter({ from: "2026-02-30", to: "nope" }, TODAY)).toMatchObject({ from: TODAY, to: TODAY });
  });

  it("shows the single end day when only `to` is given", () => {
    expect(normalizeAttendanceFilter({ to: "2026-09-10" }, TODAY)).toMatchObject({ from: "2026-09-10", to: "2026-09-10" });
  });

  it("clamps the range to MAX_RANGE_DAYS, keeping the end date", () => {
    const f = normalizeAttendanceFilter({ from: "2025-01-01", to: TODAY }, TODAY);
    const days = (Date.parse(`${f.to}T00:00:00Z`) - Date.parse(`${f.from}T00:00:00Z`)) / 86_400_000 + 1;
    expect(f.to).toBe(TODAY);
    expect(days).toBe(MAX_RANGE_DAYS);
  });

  it("only accepts uuid-like ids and known statuses", () => {
    const id = "f75a63c0-1dc0-4bc6-b56c-566fb796b040";
    expect(normalizeAttendanceFilter({ person: id, worksite: "x' or 1=1", status: "open" }, TODAY)).toMatchObject({
      personId: id, worksiteId: null, status: "open",
    });
    expect(normalizeAttendanceFilter({ status: "weird" }, TODAY).status).toBe("all");
  });
});

describe("worked time", () => {
  it("computes minutes and formats H:mm", () => {
    expect(workedMinutes("2026-09-23T00:58:00Z", "2026-09-23T10:02:00Z")).toBe(544);
    expect(workedMinutes("2026-09-23T00:58:00Z", null)).toBeNull();
    expect(formatHoursMinutes(544)).toBe("9:04");
    expect(formatHoursMinutes(0)).toBe("0:00");
  });
});

describe("summarizeAttendance", () => {
  const row = (patch: Partial<AdminAttendanceRow>): AdminAttendanceRow => ({
    id: crypto.randomUUID(), personId: "p1", personName: "", worksiteId: "w", worksiteName: "", workDate: TODAY,
    clockInAt: "2026-09-23T01:00:00Z", clockInLatitude: 0, clockInLongitude: 0, clockInWithinRadius: true,
    clockOutAt: "2026-09-23T09:00:00Z", clockOutLatitude: 0, clockOutLongitude: 0, clockOutWithinRadius: true,
    clockOutWorksiteName: null, clockInPhotoUrl: null, clockOutPhotoUrl: null, workedMinutes: 480, ...patch,
  });

  it("counts records, distinct employees, open, total minutes and out-of-radius", () => {
    const s = summarizeAttendance([
      row({}),
      row({ personId: "p2", clockOutAt: null, clockOutLatitude: null, clockOutLongitude: null, clockOutWithinRadius: null, workedMinutes: null }),
      row({ personId: "p2", clockInWithinRadius: false }),
      row({ clockOutWithinRadius: false }),
    ]);
    expect(s).toEqual({ records: 4, employees: 2, open: 1, totalMinutes: 1440, outOfRadius: 2 });
  });
});

describe("Bangkok local time conversion", () => {
  it("round-trips datetime-local values through UTC", () => {
    expect(bangkokLocalToIso("2026-09-23T07:58")).toBe("2026-09-23T00:58:00.000Z");
    expect(isoToBangkokLocal("2026-09-23T00:58:00.000Z")).toBe("2026-09-23T07:58");
    expect(isoToBangkokLocal("2026-09-23T20:30:00Z")).toBe("2026-09-24T03:30");
  });

  it("rejects malformed values", () => {
    expect(() => bangkokLocalToIso("2026-09-23 07:58")).toThrow();
    expect(() => bangkokLocalToIso("2026-02-30T07:58")).toThrow();
    expect(() => bangkokLocalToIso("2026-09-23T24:00")).toThrow();
  });
});

describe("validateCorrection", () => {
  const now = new Date("2026-09-23T12:00:00Z"); // 19:00 Bangkok

  it("accepts a normal shift and derives the Bangkok work date", () => {
    expect(validateCorrection({ clockIn: "2026-09-23T07:58", clockOut: "2026-09-23T17:05" }, now)).toEqual({
      clockInAt: "2026-09-23T00:58:00.000Z",
      clockOutAt: "2026-09-23T10:05:00.000Z",
      workDate: "2026-09-23",
    });
  });

  it("allows leaving clock-out blank", () => {
    expect(validateCorrection({ clockIn: "2026-09-23T07:58", clockOut: "" }, now).clockOutAt).toBeNull();
  });

  it("rejects future times, out-before-in, and shifts over 24 hours", () => {
    expect(() => validateCorrection({ clockIn: "2026-09-23T20:00", clockOut: null }, now)).toThrow("อนาคต");
    expect(() => validateCorrection({ clockIn: "2026-09-23T08:00", clockOut: "2026-09-23T20:00" }, now)).toThrow("อนาคต");
    expect(() => validateCorrection({ clockIn: "2026-09-23T08:00", clockOut: "2026-09-23T08:00" }, now)).toThrow("หลังเวลาเข้างาน");
    expect(() => validateCorrection({ clockIn: "2026-09-21T08:00", clockOut: "2026-09-22T08:01" }, now)).toThrow("24");
  });
});
