import { describe, expect, it } from "vitest";
import { diffAuditData } from "@/lib/fuel/audit-diff";

describe("diffAuditData", () => {
  it("lists only changed fields, sorted, ignoring bookkeeping columns", () => {
    expect(
      diffAuditData(
        { id: "1", litres: 10, note: null, updated_at: "a", updated_by: "x" },
        { id: "1", litres: 12, note: "fix", updated_at: "b", updated_by: "y" }
      )
    ).toEqual([
      { field: "litres", before: 10, after: 12 },
      { field: "note", before: null, after: "fix" },
    ]);
  });

  it("treats a missing side as null (insert/delete)", () => {
    expect(diffAuditData(null, { id: "1", litres: 5 })).toEqual([
      { field: "id", before: null, after: "1" },
      { field: "litres", before: null, after: 5 },
    ]);
  });
});
