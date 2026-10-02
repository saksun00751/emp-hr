import { describe, expect, it } from "vitest";
import { decideErrorMessage, defaultApprovalTimes, validateApprovalTimes, validateClockOutTime } from "@/lib/attendance-corrections";

const NOW = new Date("2026-10-03T10:00:00Z"); // 17:00 in Bangkok

describe("defaultApprovalTimes", () => {
  it("suggests a normal 08:00-17:00 day on the requested date", () => {
    expect(defaultApprovalTimes("2026-10-01")).toEqual({ clockIn: "2026-10-01T08:00", clockOut: "2026-10-01T17:00" });
  });
});

describe("validateApprovalTimes", () => {
  it("returns ISO instants for a valid day", () => {
    expect(validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T08:00", clockOut: "2026-10-01T17:30" }, NOW)).toEqual({
      clockInAt: "2026-10-01T01:00:00.000Z",
      clockOutAt: "2026-10-01T10:30:00.000Z",
    });
  });

  it("requires clock-in on the requested Bangkok date", () => {
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-02T08:00", clockOut: "2026-10-02T17:00" }, NOW)).toThrow("2026-10-01");
    // 00:30 Bangkok is still the requested day even though it is the previous day in UTC.
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T00:30", clockOut: "2026-10-01T09:00" }, NOW)).not.toThrow();
  });

  it("allows a night shift to end after midnight", () => {
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T20:00", clockOut: "2026-10-02T05:00" }, NOW)).not.toThrow();
  });

  it("rejects clock-out at or before clock-in", () => {
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T09:00", clockOut: "2026-10-01T09:00" }, NOW)).toThrow("หลังเวลาเข้างาน");
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T09:00", clockOut: "2026-10-01T08:00" }, NOW)).toThrow("หลังเวลาเข้างาน");
  });

  it("rejects shifts longer than 24 hours", () => {
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "2026-10-01T01:00", clockOut: "2026-10-02T02:00" }, NOW)).toThrow("24");
  });

  it("rejects times in the future", () => {
    expect(() => validateApprovalTimes("2026-10-03", { clockIn: "2026-10-03T08:00", clockOut: "2026-10-03T18:00" }, NOW)).toThrow("อนาคต");
  });

  it("rejects malformed values", () => {
    expect(() => validateApprovalTimes("2026-10-01", { clockIn: "", clockOut: "2026-10-01T17:00" }, NOW)).toThrow("รูปแบบ");
  });
});

describe("decideErrorMessage", () => {
  it("translates the database exceptions", () => {
    expect(decideErrorMessage("correction request is not pending")).toContain("ดำเนินการไปแล้ว");
    expect(decideErrorMessage("overlaps existing attendance")).toContain("ซ้อน");
    expect(decideErrorMessage("correction request not found")).toBe("ไม่พบคำขอนี้");
  });
  it("returns null for anything else", () => {
    expect(decideErrorMessage("connection reset")).toBeNull();
  });
});

describe("validateClockOutTime", () => {
  const OPEN_IN = "2026-10-01T01:00:00.000Z"; // 08:00 Bangkok

  it("returns the ISO instant for a clock-out after the open clock-in", () => {
    expect(validateClockOutTime(OPEN_IN, "2026-10-01T17:00", NOW)).toBe("2026-10-01T10:00:00.000Z");
  });

  it("rejects a clock-out at or before the recorded clock-in", () => {
    expect(() => validateClockOutTime(OPEN_IN, "2026-10-01T08:00", NOW)).toThrow("หลังเวลาเข้างาน");
    expect(() => validateClockOutTime(OPEN_IN, "2026-10-01T07:00", NOW)).toThrow("หลังเวลาเข้างาน");
  });

  it("rejects shifts longer than 24 hours and times in the future", () => {
    expect(() => validateClockOutTime(OPEN_IN, "2026-10-02T09:00", NOW)).toThrow("24");
    expect(() => validateClockOutTime("2026-10-03T01:00:00.000Z", "2026-10-03T18:00", NOW)).toThrow("อนาคต");
  });

  it("explains a request whose open record is gone", () => {
    expect(decideErrorMessage("no open attendance to close")).toContain("ไม่พบบันทึกเข้างาน");
  });
});
