import { describe, expect, it } from "vitest";
import { REPORT_DEFINITIONS } from "@/lib/report-catalog";
import { loadReport } from "@/lib/reports";
import { ownerSession } from "./fuel-helpers";

describe("date-range reports", () => {
  it("loads every report with the expected summary shape", async () => {
    const { supabase } = await ownerSession();
    const range = { from: "2026-01-01", to: "2026-12-31" };

    for (const definition of REPORT_DEFINITIONS) {
      const report = await loadReport(supabase, definition.slug, range);
      expect(report.metrics).toHaveLength(4);
      expect(report.columns.length).toBeGreaterThan(0);
      expect(report.rows).toBeInstanceOf(Array);
      expect(typeof report.truncated).toBe("boolean");
    }
  });
});
