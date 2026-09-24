import { describe, expect, it } from "vitest";
import { listAuditLog } from "@/lib/fuel/audit";
import { resolveFuelAttachmentPath } from "@/lib/fuel/attachment-path";
import { deleteDepot, getDepot, listLedger, saveDepot, setDepotActive } from "@/lib/fuel/depots";
import { monthlySummary, monthlySummaryCsv } from "@/lib/fuel/reports";
import { deleteTransfer, getTransfer, saveTransfer, type SaveTransferInput } from "@/lib/fuel/transfers";
import { PermissionDeniedError } from "@/lib/permissions";
import { serviceRole } from "@/lib/fuel/access";
import { adminSession, ownerSession, seedFuelType, seedVehicle, unique } from "./fuel-helpers";

async function setup(opening = 500) {
  const { supabase, id: ownerId } = await ownerSession();
  const fuelTypeId = await seedFuelType();
  const make = (openingBalanceLitres: number, vehicleId: string | null = null) =>
    saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId,
      capacityLitres: 1000,
      lowStockLitres: 0,
      openingBalanceLitres,
      isActive: true,
      vehicleId,
    });
  return { supabase, ownerId, fuelTypeId, from: await make(opening), to: await make(0), make };
}

const input = (ctx: { from: string; to: string }, overrides: Partial<SaveTransferInput> = {}): SaveTransferInput => ({
  fromDepotId: ctx.from,
  toDepotId: ctx.to,
  transferredAt: "2026-09-20T03:00:00.000Z",
  litres: 100,
  photoPath: null,
  note: null,
  ...overrides,
});

describe("fuel transfers (services)", () => {
  it("saves, reads, edits and deletes a transfer", async () => {
    const ctx = await setup();
    const id = await saveTransfer(ctx.supabase, input(ctx, { note: "  ย้ายไปรถ  " }));
    expect(await getTransfer(ctx.supabase, id)).toMatchObject({
      fromDepotId: ctx.from,
      toDepotId: ctx.to,
      litres: 100,
      note: "ย้ายไปรถ",
      recordedVia: "admin",
      meterBefore: null,
      extraPhotoPaths: [],
    });
    expect(await getDepot(ctx.supabase, ctx.to)).toMatchObject({ balanceLitres: 100, transferredInLitres: 100 });
    expect(await getDepot(ctx.supabase, ctx.from)).toMatchObject({ balanceLitres: 400, transferredOutLitres: 100 });

    await saveTransfer(ctx.supabase, input(ctx, { id, litres: 150 }));
    expect((await getDepot(ctx.supabase, ctx.to))?.balanceLitres).toBe(150);

    await deleteTransfer(ctx.supabase, id);
    expect(await getTransfer(ctx.supabase, id)).toBeNull();
    expect((await getDepot(ctx.supabase, ctx.from))?.balanceLitres).toBe(500);
  });

  it("maps database rules to Thai FuelErrors", async () => {
    const ctx = await setup(50);
    await expect(saveTransfer(ctx.supabase, input(ctx, { litres: 80 }))).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
    });
    await expect(saveTransfer(ctx.supabase, input(ctx, { toDepotId: ctx.from }))).rejects.toThrow(
      "คลังต้นทางและปลายทางต้องเป็นคนละคลัง"
    );
    const other = await saveDepot(ctx.supabase, {
      name: unique("คลัง"), fuelTypeId: await seedFuelType(), capacityLitres: 100, lowStockLitres: 0,
      openingBalanceLitres: 0, isActive: true,
    });
    await expect(saveTransfer(ctx.supabase, input(ctx, { toDepotId: other, litres: 10 }))).rejects.toMatchObject({
      code: "FUEL_TYPE_MISMATCH",
      message: "ชนิดน้ำมันของสองคลังไม่ตรงกัน",
    });
    await expect(saveTransfer(ctx.supabase, input(ctx, { litres: 0 }))).rejects.toThrow("จำนวนลิตรต้องมากกว่า 0");
  });

  it("checks permissions per action", async () => {
    const ctx = await setup();
    const creator = await adminSession([["fuel_stock", "create"]]);
    const id = await saveTransfer(creator.supabase, input(ctx, { litres: 10 }));
    // create alone cannot read, update or delete
    await expect(getTransfer(creator.supabase, id)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(saveTransfer(creator.supabase, input(ctx, { id }))).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(deleteTransfer(creator.supabase, id)).rejects.toBeInstanceOf(PermissionDeniedError);

    const reader = await adminSession([["fuel_stock", "read"]]);
    expect(await getTransfer(reader.supabase, id)).toMatchObject({ litres: 10 });
    await expect(saveTransfer(reader.supabase, input(ctx))).rejects.toBeInstanceOf(PermissionDeniedError);

    const updater = await adminSession([["fuel_stock", "update"]]);
    await saveTransfer(updater.supabase, input(ctx, { id, litres: 20 }));
    await expect(saveTransfer(updater.supabase, input(ctx))).rejects.toBeInstanceOf(PermissionDeniedError);

    const deleter = await adminSession([["fuel_stock", "delete"]]);
    await deleteTransfer(deleter.supabase, id);

    const recordsOnly = await adminSession([["fuel_records", "read"], ["fuel_records", "create"]]);
    await expect(getTransfer(recordsOnly.supabase, id)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(saveTransfer(recordsOnly.supabase, input(ctx))).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(deleteTransfer(recordsOnly.supabase, id)).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("lists both legs in the ledger and adds transfer columns to the monthly report", async () => {
    const ctx = await setup(500);
    await saveTransfer(ctx.supabase, input(ctx, { litres: 120, transferredAt: "2026-08-15T03:00:00.000Z" }));
    const range = { fromIso: "2026-08-01T00:00:00Z", toIso: "2026-09-01T00:00:00Z" };
    const fromRows = await listLedger(ctx.supabase, { depotId: ctx.from, ...range });
    const toRows = await listLedger(ctx.supabase, { depotId: ctx.to, ...range });
    expect(fromRows[0]).toMatchObject({ kind: "transfer_out", deltaLitres: -120, runningBalance: 380, recordedVia: "admin" });
    expect(toRows[0]).toMatchObject({ kind: "transfer_in", deltaLitres: 120, runningBalance: 120 });

    const summary = await monthlySummary(ctx.supabase, "2026-08");
    expect(summary.find((s) => s.depotId === ctx.from)).toMatchObject({ transferredOutLitres: 120, closingBalance: 380 });
    expect(summary.find((s) => s.depotId === ctx.to)).toMatchObject({ transferredInLitres: 120, closingBalance: 120 });
    const csv = monthlySummaryCsv(summary.filter((s) => s.depotId === ctx.to));
    expect(csv).toContain("ย้ายเข้า (ลิตร)");
    expect(csv).toContain("120.00");
  });

  it("audits transfers and shows them to fuel_stock readers", async () => {
    const ctx = await setup();
    const id = await saveTransfer(ctx.supabase, input(ctx));
    const range = { fromIso: "2020-01-01T00:00:00Z", toIso: "2100-01-01T00:00:00Z" };
    const entries = await listAuditLog(ctx.supabase, { ...range, table: "fuel_transfers", limit: 5000 });
    expect(entries.find((e) => e.rowId === id)).toMatchObject({ action: "insert", changedByName: expect.any(String) });
    const reader = await adminSession([["fuel_stock", "read"]]);
    expect((await listAuditLog(reader.supabase, { ...range, table: "fuel_transfers", limit: 5000 })).some((e) => e.rowId === id)).toBe(true);
    const recordsOnly = await adminSession([["fuel_records", "read"]]);
    expect((await listAuditLog(recordsOnly.supabase, { ...range, table: "fuel_transfers", limit: 5000 })).some((e) => e.rowId === id)).toBe(false);
  });

  it("resolves transfer photos 1-3 from the gated record", async () => {
    const ctx = await setup();
    const id = await saveTransfer(ctx.supabase, input(ctx, { photoPath: "admin/a.jpg" }));
    await serviceRole().from("fuel_transfers").update({ extra_photo_paths: ["app/b.jpg", "app/c.jpg"] }).eq("id", id);
    expect(await resolveFuelAttachmentPath(ctx.supabase, "transfer", id, 1)).toBe("admin/a.jpg");
    expect(await resolveFuelAttachmentPath(ctx.supabase, "transfer", id, 2)).toBe("app/b.jpg");
    expect(await resolveFuelAttachmentPath(ctx.supabase, "transfer", id, 3)).toBe("app/c.jpg");
    expect(await resolveFuelAttachmentPath(ctx.supabase, "transfer", id, 4)).toBeNull();
    expect(await resolveFuelAttachmentPath(ctx.supabase, "transfer", crypto.randomUUID(), 1)).toBeNull();
    const recordsOnly = await adminSession([["fuel_records", "read"]]);
    await expect(resolveFuelAttachmentPath(recordsOnly.supabase, "transfer", id, 1)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("vehicle-linked depots (services)", () => {
  it("links a vehicle and reports its label", async () => {
    const ctx = await setup();
    const vehicleId = await seedVehicle();
    const id = await ctx.make(0, vehicleId);
    const depot = await getDepot(ctx.supabase, id);
    expect(depot?.vehicleId).toBe(vehicleId);
    expect(depot?.vehicleLabel).toMatch(/ · Isuzu D-Max$/);
    expect((await getDepot(ctx.supabase, ctx.from))).toMatchObject({ vehicleId: null, vehicleLabel: null });
  });

  it("rejects a second depot for the same vehicle and an inactive vehicle", async () => {
    const ctx = await setup();
    const vehicleId = await seedVehicle();
    await ctx.make(0, vehicleId);
    await expect(ctx.make(0, vehicleId)).rejects.toMatchObject({ code: "FUEL_VEHICLE_ALREADY_LINKED" });
    await expect(ctx.make(0, await seedVehicle(false))).rejects.toMatchObject({ code: "FUEL_VEHICLE_INACTIVE" });
  });

  it("keeps the link when a depot is deactivated and re-activated", async () => {
    const ctx = await setup();
    const vehicleId = await seedVehicle();
    const id = await ctx.make(0, vehicleId);
    await setDepotActive(ctx.supabase, id, false);
    expect((await getDepot(ctx.supabase, id))?.vehicleId).toBe(vehicleId);
    await setDepotActive(ctx.supabase, id, true);
    expect((await getDepot(ctx.supabase, id))?.vehicleId).toBe(vehicleId);
  });

  it("cannot delete a depot that has transfers", async () => {
    const ctx = await setup();
    await saveTransfer(ctx.supabase, input(ctx, { litres: 5 }));
    await expect(deleteDepot(ctx.supabase, ctx.to)).rejects.toMatchObject({ code: "FUEL_DEPOT_HAS_RECORDS" });
  });
});
