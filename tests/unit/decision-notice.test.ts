import { describe, expect, it } from "vitest";
import { attendanceDetails, expenseDetails, formatDecisionNotice, leaveDetails, repairDetails, supplyDetails } from "@/lib/decision-notice-format";

const decidedAt = "2026-12-30T07:30:00.000Z"; // 14:30 in Bangkok

describe("formatDecisionNotice", () => {
  it("lays out an approval in three blocks", () => {
    const details = leaveDetails({ typeName: "ลากิจ", startDate: "2027-01-05", endDate: "2027-01-06", dayPart: "full", days: 2, reason: "ทำธุระครอบครัว" });
    expect(formatDecisionNotice({ kind: "leave", approved: true, details, approver: "somying", decidedAt, note: null })).toBe(
      "✅ อนุมัติคำขอลาแล้ว\n\nประเภท: ลากิจ\nวันที่: 05-01-2027 ถึง 06-01-2027\nจำนวน: 2 วัน\nเหตุผลการลา: ทำธุระครอบครัว\n\nผู้พิจารณา: somying\nเมื่อ: 30-12-2026 14:30 น.\nหมายเหตุ: -",
    );
  });

  it("labels the note of a rejection as its reason, and survives missing details", () => {
    expect(formatDecisionNotice({ kind: "repair", approved: false, details: [], approver: null, decidedAt, note: "ไม่มีงบ" })).toBe(
      "❌ ไม่อนุมัติคำขอแจ้งซ่อม\n\nเมื่อ: 30-12-2026 14:30 น.\nเหตุผล: ไม่มีงบ",
    );
  });
});

describe("request details", () => {
  it("shows a half day once", () => {
    expect(leaveDetails({ typeName: "ลาป่วย", startDate: "2027-01-05", endDate: "2027-01-05", dayPart: "am", days: 0.5, reason: "" }))
      .toEqual(["ประเภท: ลาป่วย", "วันที่: 05-01-2027 (ครึ่งเช้า)", "จำนวน: 0.5 วัน"]);
  });

  it("lists an expense claim", () => {
    expect(expenseDetails({ claimNo: 12, categoryName: "ค่าเดินทาง", expenseDate: "2027-01-05", amount: "1500.00", description: "แท็กซี่" }))
      .toEqual(["เลขที่: 12", "หมวดค่าใช้จ่าย: ค่าเดินทาง", "วันที่: 05-01-2027", "จำนวนเงิน: ฿1,500", "รายละเอียด: แท็กซี่"]);
  });

  it("lists a repair and leaves out empty values", () => {
    expect(repairDetails({ requestNo: 3, typeName: null, itemName: "แอร์", repairDate: null, description: null }))
      .toEqual(["เลขที่: 3", "รายการ: แอร์"]);
  });

  it("puts each supply item on its own line", () => {
    expect(supplyDetails({ requestNo: 7, items: [{ name: "ปากกา", qty: 2, unit: "ด้าม" }, { name: "กระดาษ", qty: 1, unit: "รีม" }], reason: "ใช้ในสำนักงาน" }))
      .toEqual(["เลขที่: 7", "• ปากกา 2 ด้าม", "• กระดาษ 1 รีม", "เหตุผลการเบิก: ใช้ในสำนักงาน"]);
  });

  it("shows attendance times in Bangkok time", () => {
    expect(attendanceDetails({ workDate: "2027-01-05", clockInAt: "2027-01-05T01:00:00Z", clockOutAt: "2027-01-05T10:00:00Z", reason: "ลืมลงเวลา" }))
      .toEqual(["วันที่: 05-01-2027", "เวลาเข้างาน: 08:00 น.", "เวลาออกงาน: 17:00 น.", "เหตุผลคำขอ: ลืมลงเวลา"]);
  });
});
