/** Layout of the LINE message that tells an employee how their request was decided. emp-api keeps an identical copy. */
export type DecisionKind = "leave" | "expense" | "repair" | "supply" | "attendance";

const KIND_LABEL: Record<DecisionKind, string> = {
  leave: "ลา", expense: "เบิกค่าใช้จ่าย", repair: "แจ้งซ่อม", supply: "เบิกวัสดุอุปกรณ์", attendance: "บันทึกเวลาย้อนหลัง",
};

const displayDate = (isoDate: string) => isoDate.split("-").reverse().join("-");
/** Bangkok has no daylight saving, so a fixed offset is exact. */
const bangkok = (instant: string) => new Date(new Date(instant).getTime() + 7 * 60 * 60 * 1000).toISOString();
const time = (instant: string) => `${bangkok(instant).slice(11, 16)} น.`;
const line = (label: string, value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? "" : `${label}: ${value}`);
const compact = (lines: string[]) => lines.filter(Boolean);

export function formatDecisionNotice(input: {
  kind: DecisionKind; approved: boolean; details: string[]; approver: string | null; decidedAt: string; note: string | null;
  /** Replaces the approved / not approved heading. */
  title?: string;
}): string {
  const label = KIND_LABEL[input.kind];
  const decision = compact([
    line("ผู้พิจารณา", input.approver),
    `เมื่อ: ${displayDate(bangkok(input.decidedAt).slice(0, 10))} ${time(input.decidedAt)}`,
    input.approved ? `หมายเหตุ: ${input.note || "-"}` : line("เหตุผล", input.note),
  ]);
  return [
    input.title ?? (input.approved ? `✅ อนุมัติคำขอ${label}แล้ว` : `❌ ไม่อนุมัติคำขอ${label}`),
    input.details.join("\n"),
    decision.join("\n"),
  ].filter(Boolean).join("\n\n");
}

export function leaveDetails(r: { typeName: string | null; startDate: string; endDate: string; dayPart: string; days: number | string; reason: string | null }): string[] {
  const range = r.endDate === r.startDate ? displayDate(r.startDate) : `${displayDate(r.startDate)} ถึง ${displayDate(r.endDate)}`;
  const half = r.dayPart === "am" ? " (ครึ่งเช้า)" : r.dayPart === "pm" ? " (ครึ่งบ่าย)" : "";
  return compact([line("ประเภท", r.typeName), `วันที่: ${range}${half}`, `จำนวน: ${Number(r.days)} วัน`, line("เหตุผลการลา", r.reason)]);
}

export function expenseDetails(r: { claimNo: number | string; categoryName: string | null; expenseDate: string | null; amount: number | string; description: string | null }): string[] {
  return compact([
    line("เลขที่", r.claimNo), line("หมวดค่าใช้จ่าย", r.categoryName), line("วันที่", r.expenseDate && displayDate(r.expenseDate)),
    `จำนวนเงิน: ฿${Number(r.amount).toLocaleString("th-TH")}`, line("รายละเอียด", r.description),
  ]);
}

export function repairDetails(r: { requestNo: number | string; typeName: string | null; itemName: string | null; repairDate: string | null; description: string | null }): string[] {
  return compact([
    line("เลขที่", r.requestNo), line("ประเภทการซ่อม", r.typeName), line("รายการ", r.itemName),
    line("วันที่", r.repairDate && displayDate(r.repairDate)), line("รายละเอียด", r.description),
  ]);
}

export function supplyDetails(r: { requestNo: number | string; items: Array<{ name: string; qty: number; unit: string }>; reason: string | null }): string[] {
  return compact([line("เลขที่", r.requestNo), ...r.items.map((item) => `• ${item.name} ${item.qty} ${item.unit}`), line("เหตุผลการเบิก", r.reason)]);
}

export function attendanceDetails(r: { workDate: string; clockInAt: string | null; clockOutAt: string | null; reason: string | null }): string[] {
  return compact([
    `วันที่: ${displayDate(r.workDate)}`, line("เวลาเข้างาน", r.clockInAt && time(r.clockInAt)),
    line("เวลาออกงาน", r.clockOutAt && time(r.clockOutAt)), line("เหตุผลคำขอ", r.reason),
  ]);
}
