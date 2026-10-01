/**
 * Pure helpers for sending payslips over LINE: no I/O, unit-tested in
 * tests/unit/payslip-send.test.ts. The I/O side lives in lib/payslips.ts.
 */

export type PayslipFileType = "pdf" | "image";

/** Signed links in sent messages stay valid this long (7 days). */
export const PAYSLIP_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/** "2026-09" or "2026-09-01" -> "2026-09-01" (pay_period is always the first day of the month). */
export function normalizePayPeriod(value: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:-01)?$/.exec(value);
  if (!match) throw new Error("เดือนของสลิปเงินเดือนไม่ถูกต้อง");
  return `${match[1]}-${match[2]}-01`;
}

/** "2026-09-01" -> "กันยายน 2569". */
export function payPeriodLabel(value: string): string {
  const [year, month] = normalizePayPeriod(value).split("-");
  return `${THAI_MONTHS[Number(month) - 1]} ${Number(year) + 543}`;
}

export type LineMessage =
  | { type: "text"; text: string }
  | { type: "image"; originalContentUrl: string; previewImageUrl: string };

/** LINE cannot push PDF files, so a PDF goes as a download link; an image goes as a real image message. */
export function buildPayslipMessages(fileType: PayslipFileType, label: string, url: string): LineMessage[] {
  const title = `สลิปเงินเดือนงวด ${label}`;
  if (fileType === "image") {
    return [
      { type: "text", text: title },
      { type: "image", originalContentUrl: url, previewImageUrl: url },
    ];
  }
  const days = PAYSLIP_LINK_TTL_SECONDS / 86400;
  return [{ type: "text", text: `${title}\nดาวน์โหลดสลิป (ลิงก์ใช้ได้ ${days} วัน):\n${url}` }];
}

export interface PayslipStatus {
  id: string;
  fileType: PayslipFileType;
  fileName: string | null;
  sentAt: string | null;
  sendError: string | null;
}

/** Has a file and has not been sent yet. */
export function isSendable(row: { payslip: PayslipStatus | null }): boolean {
  return row.payslip !== null && row.payslip.sentAt === null;
}

/** Unsent and the last send attempt failed or was skipped. */
export function isFailed(row: { payslip: PayslipStatus | null }): boolean {
  return isSendable(row) && row.payslip!.sendError !== null;
}
