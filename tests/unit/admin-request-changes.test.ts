import { describe, expect, it } from "vitest";
import { decisionNotice, trackPendingChanges, type PendingRequestGroup } from "@/lib/admin-request-types";

const group = (ids: string[], count: number | null = ids.length): PendingRequestGroup => ({
  type: "leave",
  count,
  latest: ids.map((id) => ({ id, personName: "a", createdAt: "2026-12-30T00:00:00Z" })),
});

describe("trackPendingChanges", () => {
  it("reports nothing for the first reading or an unchanged one", () => {
    const changed = trackPendingChanges([group(["1"])]);
    expect(changed([group(["1"])])).toBe(false);
  });

  it("reports a request that left or joined the pending list, once", () => {
    const changed = trackPendingChanges([group(["1", "2"])]);
    expect(changed([group(["2"])])).toBe(true);
    expect(changed([group(["2"])])).toBe(false);
    expect(changed([group(["3", "2"])])).toBe(true);
  });

  it("notices a decision on a request older than the latest ones listed", () => {
    const changed = trackPendingChanges([group(["9"], 8)]);
    expect(changed([group(["9"], 7)])).toBe(true);
  });

  it("ignores a type that could not be read", () => {
    const changed = trackPendingChanges([group(["1"])]);
    expect(changed([group([], null)])).toBe(false);
    expect(changed([group(["1"])])).toBe(false);
  });
});

describe("decisionNotice", () => {
  const now = Date.parse("2026-12-30T07:00:00Z");
  const row = (over: object) => ({ id: "1", status: "approved", decided_at: "2026-12-30T06:59:30Z", ...over });

  it("names each outcome", () => {
    expect(decisionNotice("leave", row({}), false, now)).toEqual({ tone: "success", title: "คำขอลา: อนุมัติแล้ว" });
    expect(decisionNotice("repair", row({ status: "rejected" }), false, now)).toEqual({ tone: "error", title: "แจ้งซ่อม: ไม่อนุมัติ" });
    expect(decisionNotice("supply", row({ status: "cancelled", decided_at: null }), true, now)).toEqual({ tone: "info", title: "เบิกของ: พนักงานยกเลิก" });
    expect(decisionNotice("password_reset", row({ status: "completed" }), true, now)).toEqual({ tone: "success", title: "ขอรีเซ็ตรหัสผ่าน: ดำเนินการแล้ว" });
  });

  it("stays silent for pending rows and later edits of old decisions", () => {
    expect(decisionNotice("leave", row({ status: "pending" }), true, now)).toBeNull();
    expect(decisionNotice("leave", row({ decided_at: "2026-12-01T00:00:00Z" }), false, now)).toBeNull();
  });
});
