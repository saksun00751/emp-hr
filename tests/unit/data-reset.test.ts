import { describe, expect, it, vi } from "vitest";
import { executeReset, removeResetFiles } from "@/lib/data-reset";

describe("executeReset", () => {
  it("rejects a wrong confirmation before touching the database", async () => {
    const untouchable = new Proxy({}, { get: () => { throw new Error("database was touched"); } });
    await expect(executeReset(untouchable as never, "employees", "พนัก")).rejects.toThrow("ไม่ตรง");
  });
});

function fakeStorage(failBucket?: string) {
  const calls: { bucket: string; paths: string[] }[] = [];
  return {
    calls,
    from: (bucket: string) => ({
      remove: vi.fn(async (paths: string[]) => {
        calls.push({ bucket, paths });
        return { error: bucket === failBucket ? new Error("down") : null };
      }),
    }),
  };
}

describe("removeResetFiles", () => {
  it("groups by bucket and removes at most 100 paths per call", async () => {
    const storage = fakeStorage();
    const files = Array.from({ length: 150 }, (_, i) => ({ bucket: "payslips", path: `p${i}` }));
    files.push({ bucket: "avatars", path: "a" });
    await expect(removeResetFiles(storage, files)).resolves.toEqual([]);
    expect(storage.calls.map((c) => [c.bucket, c.paths.length])).toEqual([["payslips", 100], ["payslips", 50], ["avatars", 1]]);
  });

  it("returns the files it could not remove and keeps going", async () => {
    const storage = fakeStorage("payslips");
    const files = [{ bucket: "payslips", path: "x" }, { bucket: "avatars", path: "a" }];
    await expect(removeResetFiles(storage, files)).resolves.toEqual([{ bucket: "payslips", path: "x" }]);
    expect(storage.calls).toHaveLength(2);
  });
});
