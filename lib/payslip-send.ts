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
  | { type: "image"; originalContentUrl: string; previewImageUrl: string }
  | { type: "flex"; altText: string; contents: object };

/** LINE cannot push PDF files, so a PDF goes as a card with a button to the link; an image goes as a real image message. */
export function buildPayslipMessages(fileType: PayslipFileType, label: string, url: string): LineMessage[] {
  const title = `ใบแจ้งเงินเดือน ประจำงวด ${label}`;
  if (fileType === "image") {
    return [
      { type: "text", text: title },
      { type: "image", originalContentUrl: url, previewImageUrl: url },
    ];
  }
  const days = PAYSLIP_LINK_TTL_SECONDS / 86400;
  return [
    {
      type: "flex",
      altText: title,
      contents: {
        type: "bubble",
        body: {
          type: "box",
          layout: "vertical",
          spacing: "sm",
          contents: [
            { type: "text", text: "ใบแจ้งเงินเดือน", weight: "bold", size: "xl" },
            { type: "text", text: `ประจำงวด ${label}`, size: "md", wrap: true },
            { type: "text", text: `ลิงก์มีอายุ ${days} วัน`, size: "sm", color: "#888888" },
          ],
        },
        footer: {
          type: "box",
          layout: "vertical",
          contents: [{ type: "button", style: "primary", color: "#E0520F", action: { type: "uri", label: "เปิดดูเอกสาร", uri: url } }],
        },
      },
    },
  ];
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

/** Shared by the upload server code and the bulk-upload review dialog. */
export const PAYSLIP_FILE_RULES: Record<string, { fileType: PayslipFileType; extension: string; maxBytes: number }> = {
  "application/pdf": { fileType: "pdf", extension: "pdf", maxBytes: 10 * 1024 * 1024 },
  // LINE's image message preview must be <= 1 MB and we reuse one URL for both.
  "image/jpeg": { fileType: "image", extension: "jpg", maxBytes: 1024 * 1024 },
  "image/png": { fileType: "image", extension: "png", maxBytes: 1024 * 1024 },
};

/** Why this file cannot be a Payslip, or null when it can. */
export function checkPayslipFile(mime: string, size: number): string | null {
  const rule = PAYSLIP_FILE_RULES[mime];
  if (!rule) return "รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG";
  if (size <= 0) return "ไฟล์สลิปเงินเดือนว่างเปล่า";
  if (size <= rule.maxBytes) return null;
  return rule.fileType === "pdf" ? "ไฟล์ PDF สลิปเงินเดือนต้องมีขนาดไม่เกิน 10 MB" : "รูปสลิปเงินเดือนต้องมีขนาดไม่เกิน 1 MB";
}

/**
 * Employees whose code appears in the file name. `-`, `_` and spaces inside a
 * code are interchangeable or optional; letters or digits may not touch the
 * code, so VSC-100 never matches a VSC-1000 file.
 */
export function matchPayslipFile(fileName: string, rows: { personId: string; employeeCode: string }[]): string[] {
  return rows
    .filter(({ employeeCode }) => {
      const parts = employeeCode.split(/[-_ ]+/).filter(Boolean);
      if (parts.length === 0) return false;
      const code = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[-_ ]?");
      return new RegExp(`(?<![a-z0-9])${code}(?![a-z0-9])`, "i").test(fileName);
    })
    .map((row) => row.personId);
}

export type PayslipBucket = "missing" | "waiting" | "sent" | "failed";

/** The single status an Employee's month is counted and filtered under. */
export function payslipBucket(row: { payslip: PayslipStatus | null }): PayslipBucket {
  if (!row.payslip) return "missing";
  if (row.payslip.sentAt) return "sent";
  return row.payslip.sendError ? "failed" : "waiting";
}

/** ("2026-12", 1) -> "2027-01". */
export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

const THAI_MONTH_ABBREVIATIONS = [
  "ม.?ค", "ก.?พ", "มี.?ค", "เม.?ย", "พ.?ค", "มิ.?ย",
  "ก.?ค", "ส.?ค", "ก.?ย", "ต.?ค", "พ.?ย", "ธ.?ค",
];

/**
 * The month a file name mentions when it is not the selected one, so the admin
 * can catch a slip dragged into the wrong pay period; null when the name has no
 * recognisable month or agrees. Understands YYYY-MM, MM-YYYY (either era) and
 * Thai month names; a Thai name is compared by month only.
 */
export function otherMonthInFileName(fileName: string, month: string): string | null {
  const [year, selected] = month.split("-").map(Number);
  const yearFirst = /(?<!\d)(20\d\d|25\d\d)[-_. ]?(0[1-9]|1[0-2])(?!\d)/.exec(fileName);
  const monthFirst = /(?<!\d)(0[1-9]|1[0-2])[-_. ](20\d\d|25\d\d)(?!\d)/.exec(fileName);
  const found = yearFirst ? [yearFirst[1], yearFirst[2]] : monthFirst ? [monthFirst[2], monthFirst[1]] : null;
  if (found) {
    const foundYear = Number(found[0]) > 2400 ? Number(found[0]) - 543 : Number(found[0]);
    if (foundYear === year && Number(found[1]) === selected) return null;
    return payPeriodLabel(`${foundYear}-${found[1]}`);
  }
  // An abbreviation must stand alone, otherwise ordinary words would contain it.
  const index = THAI_MONTHS.findIndex(
    (name, i) =>
      fileName.includes(name) ||
      new RegExp(`(?<![ก-๙])${THAI_MONTH_ABBREVIATIONS[i]}\\.?(?![ก-๙])`).test(fileName)
  );
  return index === -1 || index + 1 === selected ? null : THAI_MONTHS[index];
}
