import { describe, expect, it } from "vitest";
import { trackPendingChanges, type PendingRequestGroup } from "@/lib/admin-request-types";

const group = (ids: string[], count: number | null = ids.length): PendingRequestGroup => ({
  type: "leave",
  count,
  latest: ids.map((id) => ({ id, personName: "a", createdAt: "2026-12-30T00:00:00Z" })),
});

describe("trackPendingChanges", () => {
  it("reports nothing for the first reading or an unchanged one", () => {
    const changed = trackPendingChanges([group(["1"])]);
    expect(changed([group(["1"])])).toBe(false);
  });

  it("reports a request that left or joined the pending list, once", () => {
    const changed = trackPendingChanges([group(["1", "2"])]);
    expect(changed([group(["2"])])).toBe(true);
    expect(changed([group(["2"])])).toBe(false);
    expect(changed([group(["3", "2"])])).toBe(true);
  });

  it("notices a decision on a request older than the latest ones listed", () => {
    const changed = trackPendingChanges([group(["9"], 8)]);
    expect(changed([group(["9"], 7)])).toBe(true);
  });

  it("ignores a type that could not be read", () => {
    const changed = trackPendingChanges([group(["1"])]);
    expect(changed([group([], null)])).toBe(false);
    expect(changed([group(["1"])])).toBe(false);
  });
});
