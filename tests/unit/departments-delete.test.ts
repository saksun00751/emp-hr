import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), client: vi.fn(), result: vi.fn(), eq: vi.fn() }));
vi.mock("@/lib/permissions", () => ({ requirePermission: mocks.permission, PermissionDeniedError: class extends Error {} }));
vi.mock("@/lib/supabase/admin", () => ({ createServiceRoleSupabaseClient: mocks.client }));
import { deleteDepartment, deleteDepartmentPosition } from "@/lib/departments";

const caller = {} as SupabaseClient;
const id = "12345678-1234-1234-1234-123456789abc";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue(undefined);
  mocks.result.mockResolvedValue({ data: { id }, error: null });
  mocks.eq.mockReturnValue({ select: () => ({ maybeSingle: mocks.result }) });
  mocks.client.mockReturnValue({ from: () => ({ delete: () => ({ eq: mocks.eq }) }) });
});
describe("deleteDepartment", () => {
  it("requires delete permission before accessing privileged data", async () => {
    mocks.permission.mockRejectedValue(new Error("denied"));
    await expect(deleteDepartment(caller, id)).rejects.toThrow("denied");
    expect(mocks.permission).toHaveBeenCalledWith(caller, "departments", "delete");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("deletes only the requested department", async () => {
    await deleteDepartment(caller, id);
    expect(mocks.eq).toHaveBeenCalledWith("id", id);
  });
  it("rejects invalid IDs without a write", async () => {
    await expect(deleteDepartment(caller, "")).rejects.toThrow("ไม่พบแผนก");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("explains why referenced departments cannot be deleted", async () => {
    mocks.result.mockResolvedValue({ data: null, error: { code: "23503" } });
    await expect(deleteDepartment(caller, id)).rejects.toThrow("กรุณาย้ายสังกัดและตำแหน่งก่อน");
  });
  it("does not report success for a missing department", async () => {
    mocks.result.mockResolvedValue({ data: null, error: null });
    await expect(deleteDepartment(caller, id)).rejects.toThrow("แผนกถูกลบไปแล้ว");
  });
});

describe("deleteDepartmentPosition", () => {
  it("blocks unauthorized deletion before using the service client", async () => {
    mocks.permission.mockRejectedValue(new Error("denied"));
    await expect(deleteDepartmentPosition(caller, id)).rejects.toThrow("denied");
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("deletes the requested position", async () => {
    await deleteDepartmentPosition(caller, id);
    expect(mocks.eq).toHaveBeenCalledWith("id", id);
    expect(mocks.permission).toHaveBeenCalledWith(caller, "departments", "delete");
  });
  it("blocks referenced positions with a useful message", async () => {
    mocks.result.mockResolvedValue({ data: null, error: { code: "23503" } });
    await expect(deleteDepartmentPosition(caller, id)).rejects.toThrow("กรุณาเปลี่ยนตำแหน่งของพนักงานก่อน");
  });
  it("reports missing positions", async () => {
    mocks.result.mockResolvedValue({ data: null, error: null });
    await expect(deleteDepartmentPosition(caller, id)).rejects.toThrow("ตำแหน่งถูกลบไปแล้ว");
  });
  it("rejects malformed IDs before a write", async () => {
    await expect(deleteDepartmentPosition(caller, "bad")).rejects.toThrow("ไม่พบตำแหน่ง");
    expect(mocks.client).not.toHaveBeenCalled();
  });
});
