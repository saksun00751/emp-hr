import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import {
  deleteIssue,
  getIssue,
  getLastOdometer,
  listIssueFormOptions,
  listVehicleHistory,
  saveIssue,
  type SaveIssueInput,
} from "@/lib/fuel/issues";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function setup(opening = 100, capacity = 1000) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: capacity,
    lowStockLitres: 0,
    openingBalanceLitres: opening,
    isActive: true,
  });
  return { supabase, depotId, vehicleId: await seedVehicle(), employeeId: await seedPerson() };
}

const issue = (
  ctx: { depotId: string; vehicleId: string; employeeId: string },
  overrides: Partial<SaveIssueInput> = {}
): SaveIssueInput => ({
  depotId: ctx.depotId,
  vehicleId: ctx.vehicleId,
  employeeId: ctx.employeeId,
  issuedAt: "2026-09-20T03:00:00.000Z",
  litres: 40,
  odometer: 10_000,
  photoPath: null,
  note: null,
  ...overrides,
});

describe("fuel issues", () => {
  it("deducts stock", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx));
    expect(await getIssue(ctx.supabase, id)).toMatchObject({ litres: 40, odometer: 10_000 });
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(60);
  });

  it("rejects issuing more than the balance", async () => {
    const ctx = await setup(30);
    await expect(saveIssue(ctx.supabase, issue(ctx, { litres: 40 }))).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
      message: expect.stringContaining("ขาดอีก 10.00 ลิตร"),
    });
  });

  it("never overdraws under concurrent issues", async () => {
    const ctx = await setup(100);
    const results = await Promise.allSettled([
      saveIssue(ctx.supabase, issue(ctx, { litres: 60 })),
      saveIssue(ctx.supabase, issue(ctx, { litres: 60 })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(40);
  });

  it("rejects retired vehicles and inactive depots for new issues", async () => {
    const ctx = await setup(100);
    await expect(saveIssue(ctx.supabase, issue(ctx, { vehicleId: await seedVehicle(false) }))).rejects.toMatchObject({
      code: "FUEL_VEHICLE_INACTIVE",
    });
    const depot = await getDepot(ctx.supabase, ctx.depotId);
    await saveDepot(ctx.supabase, { ...depot!, isActive: false });
    await expect(saveIssue(ctx.supabase, issue(ctx))).rejects.toMatchObject({ code: "FUEL_DEPOT_INACTIVE" });
  });

  it("edits litres and restores stock on delete", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx, { litres: 40 }));
    await saveIssue(ctx.supabase, issue(ctx, { id, litres: 70 }));
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(30);
    await deleteIssue(ctx.supabase, id);
    expect((await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres).toBe(100);
  });

  it("returns the last odometer and the per-vehicle history with consumption", async () => {
    const ctx = await setup(500);
    await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-08-30T03:00:00.000Z", odometer: 9_400 }));
    const a = await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-09-10T03:00:00.000Z", odometer: 10_000, litres: 50 }));
    await saveIssue(ctx.supabase, issue(ctx, { issuedAt: "2026-09-20T03:00:00.000Z", odometer: 10_600, litres: 50 }));

    expect(await getLastOdometer(ctx.supabase, ctx.vehicleId)).toBe(10_600);

    const history = await listVehicleHistory(ctx.supabase, ctx.vehicleId, {
      fromIso: "2026-09-01T00:00:00.000Z",
      toIso: "2026-10-01T00:00:00.000Z",
    });
    expect(history.map((h) => h.distance)).toEqual([600, 600]);
    expect(history.map((h) => h.perLitre)).toEqual([12, 12]);
    expect(history[0]).toMatchObject({ id: a });
  });

  it("offers active vehicles with their assignee and the employee list", async () => {
    const ctx = await setup();
    const options = await listIssueFormOptions(ctx.supabase);
    expect(options.vehicles.some((v) => v.id === ctx.vehicleId)).toBe(true);
    expect(options.employees.some((e) => e.id === ctx.employeeId)).toBe(true);
  });

  it("requires fuel_records permissions and hides issues from stock-only admins", async () => {
    const ctx = await setup(100);
    const id = await saveIssue(ctx.supabase, issue(ctx));
    const { supabase: stockOnly } = await adminSession([["fuel_stock", "read"], ["fuel_stock", "create"]]);
    await expect(saveIssue(stockOnly, issue(ctx))).rejects.toBeInstanceOf(PermissionDeniedError);
    const { data } = await stockOnly.from("fuel_issues").select("id").eq("id", id);
    expect(data ?? []).toEqual([]);
  });
});
