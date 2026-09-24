import { describe, expect, it } from "vitest";
import { splitKeeperChoices } from "@/lib/fuel/keeper-choices";

const candidates = [
  { id: "a", name: "สมชาย" },
  { id: "b", name: "สมหญิง" },
];

describe("splitKeeperChoices", () => {
  it("checks current keepers that are candidates", () => {
    expect(splitKeeperChoices(candidates, ["b"], ["สมหญิง"])).toEqual({ checkedIds: ["b"], stale: [] });
  });

  it("separates keepers that are no longer candidates", () => {
    expect(splitKeeperChoices(candidates, ["a", "x"], ["สมชาย", "อดีต"])).toEqual({
      checkedIds: ["a"],
      stale: [{ id: "x", name: "อดีต" }],
    });
  });

  it("falls back to a placeholder for a stale keeper without a name", () => {
    expect(splitKeeperChoices([], ["x"], [""]).stale).toEqual([{ id: "x", name: "(ไม่ทราบชื่อ)" }]);
  });

  it("handles no keepers", () => {
    expect(splitKeeperChoices(candidates, [], [])).toEqual({ checkedIds: [], stale: [] });
  });
});
