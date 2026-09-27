import { describe, expect, it } from "vitest";
import { MAX_REPORT_DAYS, normalizeReportRange } from "@/lib/reports";

describe("normalizeReportRange", () => {
  const today = "2026-09-25";

  it("defaults to the current month", () => {
    expect(normalizeReportRange({}, today)).toEqual({ from: "2026-09-01", to: today });
  });

  it("accepts and orders valid dates", () => {
    expect(normalizeReportRange({ from: "2026-09-20", to: "2026-09-10" }, today)).toEqual({
      from: "2026-09-10",
      to: "2026-09-20",
    });
  });

  it("rejects impossible dates and limits very large ranges", () => {
    expect(normalizeReportRange({ from: "2026-02-30", to: "bad" }, today)).toEqual({
      from: "2026-09-01",
      to: today,
    });
    const range = normalizeReportRange({ from: "2020-01-01", to: today }, today);
    const days = (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86_400_000;
    expect(days).toBe(MAX_REPORT_DAYS - 1);
  });
});
