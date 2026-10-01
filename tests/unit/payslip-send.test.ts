import { describe, expect, it } from "vitest";
import {
  buildPayslipMessages,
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
      { type: "text", text: "สลิปเงินเดือนงวด กันยายน 2569" },
      { type: "image", originalContentUrl: "https://x.test/a.png", previewImageUrl: "https://x.test/a.png" },
    ]);
  });
  it("sends a PDF payslip as one text message containing the link", () => {
    const messages = buildPayslipMessages("pdf", "กันยายน 2569", "https://x.test/a.pdf");
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe("text");
    expect((messages[0] as { text: string }).text).toContain("https://x.test/a.pdf");
    expect((messages[0] as { text: string }).text).toContain("กันยายน 2569");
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
