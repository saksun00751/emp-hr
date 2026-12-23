import { describe, expect, it } from "vitest";
import {
  buildPayslipMessages,
  checkPayslipFile,
  otherMonthInFileName,
  matchPayslipFile,
  payslipBucket,
  shiftMonth,
  isFailed,
  isSendable,
  normalizePayPeriod,
  payPeriodLabel,
} from "@/lib/payslip-send";

describe("normalizePayPeriod", () => {
  it("turns a month input value into the first day of the month", () => {
    expect(normalizePayPeriod("2026-09")).toBe("2026-09-01");
  });
  it("keeps an already-normalized value", () => {
    expect(normalizePayPeriod("2026-09-01")).toBe("2026-09-01");
  });
  it("rejects invalid values", () => {
    expect(() => normalizePayPeriod("2026-13")).toThrow();
    expect(() => normalizePayPeriod("2026-09-15")).toThrow();
    expect(() => normalizePayPeriod("")).toThrow();
  });
});

describe("payPeriodLabel", () => {
  it("formats as Thai month name and Buddhist year", () => {
    expect(payPeriodLabel("2026-09-01")).toBe("กันยายน 2569");
    expect(payPeriodLabel("2026-01")).toBe("มกราคม 2569");
  });
});

describe("buildPayslipMessages", () => {
  it("sends an image payslip as a text line plus an image message", () => {
    const messages = buildPayslipMessages("image", "กันยายน 2569", "https://x.test/a.png");
    expect(messages).toEqual([
      { type: "text", text: "ใบแจ้งเงินเดือน ประจำงวด กันยายน 2569" },
      { type: "image", originalContentUrl: "https://x.test/a.png", previewImageUrl: "https://x.test/a.png" },
    ]);
  });
  it("sends a PDF payslip as a card whose button opens the link, without showing the URL", () => {
    const messages = buildPayslipMessages("pdf", "กันยายน 2569", "https://x.test/a.pdf");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      type: "flex",
      altText: "ใบแจ้งเงินเดือน ประจำงวด กันยายน 2569",
      contents: {
        type: "bubble",
        body: { contents: [{ text: "ใบแจ้งเงินเดือน" }, { text: "ประจำงวด กันยายน 2569" }, { text: "ลิงก์มีอายุ 7 วัน" }] },
        footer: { contents: [{ type: "button", action: { type: "uri", label: "เปิดดูเอกสาร", uri: "https://x.test/a.pdf" } }] },
      },
    });
    expect(JSON.stringify(messages).split("https://").length - 1).toBe(1);
  });
});

describe("isSendable / isFailed", () => {
  const unsent = { id: "p", fileType: "pdf" as const, fileName: "a.pdf", sentAt: null, sendError: null };
  it("is sendable when a file is attached and not yet sent", () => {
    expect(isSendable({ payslip: unsent })).toBe(true);
  });
  it("is not sendable without a file or once sent", () => {
    expect(isSendable({ payslip: null })).toBe(false);
    expect(isSendable({ payslip: { ...unsent, sentAt: "2026-10-01T00:00:00Z" } })).toBe(false);
  });
  it("is failed when unsent with a send error", () => {
    expect(isFailed({ payslip: { ...unsent, sendError: "ยังไม่เชื่อม LINE" } })).toBe(true);
    expect(isFailed({ payslip: unsent })).toBe(false);
    expect(isFailed({ payslip: null })).toBe(false);
  });
});

describe("matchPayslipFile", () => {
  const rows = ["VSC-001", "VSC-100", "VSC-1000"].map((employeeCode) => ({ personId: employeeCode, employeeCode }));
  const match = (name: string) => matchPayslipFile(name, rows);

  it("finds the employee code anywhere in the file name, ignoring case", () => {
    expect(match("VSC-001.pdf")).toEqual(["VSC-001"]);
    expect(match("สลิปvsc-001_ธค.pdf")).toEqual(["VSC-001"]);
    expect(match("VSC-001-2569.pdf")).toEqual(["VSC-001"]);
  });
  it("accepts `_`, a space or nothing in place of `-`", () => {
    for (const name of ["VSC_001.pdf", "VSC 001.pdf", "vsc001.pdf"]) expect(match(name)).toEqual(["VSC-001"]);
  });
  it("does not match a code inside a longer one", () => {
    expect(match("VSC-1000.pdf")).toEqual(["VSC-1000"]);
    expect(match("VSC-0012.pdf")).toEqual([]);
    expect(match("XVSC-001.pdf")).toEqual([]);
  });
  it("returns every code found so the admin can choose", () => {
    expect(match("VSC-001 VSC-100.pdf")).toEqual(["VSC-001", "VSC-100"]);
  });
  it("treats special characters in custom codes literally and skips blank codes", () => {
    expect(matchPayslipFile("A.1.pdf", [{ personId: "a", employeeCode: "A.1" }])).toEqual(["a"]);
    expect(matchPayslipFile("AB1.pdf", [{ personId: "a", employeeCode: "A.1" }, { personId: "b", employeeCode: " " }])).toEqual([]);
  });
});

describe("checkPayslipFile", () => {
  it("accepts files within the limits", () => {
    expect(checkPayslipFile("application/pdf", 10 * 1024 * 1024)).toBeNull();
    expect(checkPayslipFile("image/png", 1024 * 1024)).toBeNull();
  });
  it("explains wrong type, empty and too large files", () => {
    expect(checkPayslipFile("text/plain", 10)).toContain("PDF, JPG");
    expect(checkPayslipFile("application/pdf", 0)).toContain("ว่างเปล่า");
    expect(checkPayslipFile("application/pdf", 10 * 1024 * 1024 + 1)).toContain("10 MB");
    expect(checkPayslipFile("image/jpeg", 1024 * 1024 + 1)).toContain("1 MB");
  });
});

describe("payslipBucket", () => {
  const payslip = { id: "1", fileType: "pdf" as const, fileName: null, sentAt: null, sendError: null };
  it("puts every row in exactly one bucket", () => {
    expect(payslipBucket({ payslip: null })).toBe("missing");
    expect(payslipBucket({ payslip })).toBe("waiting");
    expect(payslipBucket({ payslip: { ...payslip, sendError: "x" } })).toBe("failed");
    expect(payslipBucket({ payslip: { ...payslip, sentAt: "2026-12-01T00:00:00Z" } })).toBe("sent");
  });
});

describe("shiftMonth", () => {
  it("moves across year boundaries", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});

describe("otherMonthInFileName", () => {
  const other = (name: string) => otherMonthInFileName(name, "2026-12");

  it("is null when the name has no month or the selected one", () => {
    for (const name of [
      "VSC-005.pdf", "VSC-5232.pdf", "VSC-005_2026-12.pdf", "VSC-005_202612.pdf", "VSC-005_12-2569.pdf",
      "VSC-005 ธ.ค.69.pdf", "VSC-005 ธันวาคม 2569.pdf", "VSC-005_20261105.pdf", "VSC-005 สมคิด.pdf",
    ]) expect(other(name), name).toBeNull();
  });
  it("reports a different month written in numbers, in either era", () => {
    expect(other("VSC-005_2026-11.pdf")).toBe("พฤศจิกายน 2569");
    expect(other("VSC-005_256911.pdf")).toBe("พฤศจิกายน 2569");
    expect(other("VSC-005_11.2026.pdf")).toBe("พฤศจิกายน 2569");
    expect(other("VSC-005_2025-12.pdf")).toBe("ธันวาคม 2568");
  });
  it("reports a different Thai month name, with or without a year", () => {
    expect(other("VSC-005 พ.ย.69.pdf")).toBe("พฤศจิกายน");
    expect(other("VSC-005_พย.pdf")).toBe("พฤศจิกายน");
    expect(other("สลิปพฤศจิกายน VSC-005.pdf")).toBe("พฤศจิกายน");
  });
});
