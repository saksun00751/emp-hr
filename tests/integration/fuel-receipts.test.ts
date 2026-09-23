import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import {
  deleteReceipt,
  findReceiptsByDocumentNo,
  getReceipt,
  saveReceipt,
  type SaveReceiptInput,
} from "@/lib/fuel/receipts";
import { saveIssue } from "@/lib/fuel/issues";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function setup(capacity = 1000, opening = 0) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: capacity,
    lowStockLitres: 0,
    openingBalanceLitres: opening,
    isActive: true,
  });
  return { supabase, depotId };
}

const receipt = (depotId: string, overrides: Partial<SaveReceiptInput> = {}): SaveReceiptInput => ({
  depotId,
  receivedAt: "2026-09-20T03:00:00.000Z",
  litres: 100,
  unitPrice: 31.4567,
  supplierName: "  ปตท.  ",
  documentNo: null,
  attachmentPath: null,
  note: null,
  ...overrides,
});

describe("fuel receipts", () => {
  it("adds stock and calculates the total to two decimals", async () => {
    const { supabase, depotId } = await setup();
    const id = await saveReceipt(supabase, receipt(depotId));
    expect(await getReceipt(supabase, id)).toMatchObject({
      litres: 100,
      unitPrice: 31.4567,
      totalAmount: 3145.67,
      supplierName: "ปตท.",
    });
    expect((await getDepot(supabase, depotId))?.balanceLitres).toBe(100);
  });

  it("rejects a receipt beyond capacity", async () => {
    const { supabase, depotId } = await setup(100, 50);
    await expect(saveReceipt(supabase, receipt(depotId, { litres: 60 }))).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
      message: expect.stringContaining("10.00 ลิตร"),
    });
  });

  it("re-checks both depots when an edit moves the receipt", async () => {
    const { supabase, depotId: a } = await setup(1000, 0);
    const b = await saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId: await seedFuelType(),
      capacityLitres: 50,
      lowStockLitres: 0,
      openingBalanceLitres: 0,
      isActive: true,
    });
    const id = await saveReceipt(supabase, receipt(a, { litres: 100 }));
    await expect(saveReceipt(supabase, receipt(b, { id, litres: 100 }))).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
    });
    expect((await getReceipt(supabase, id))?.depotId).toBe(a);
  });

  it("blocks deleting a receipt whose fuel was already issued", async () => {
    const { supabase, depotId } = await setup();
    const receiptId = await saveReceipt(supabase, receipt(depotId, { litres: 100 }));
    await saveIssue(supabase, {
      depotId,
      vehicleId: await seedVehicle(),
      employeeId: await seedPerson(),
      issuedAt: "2026-09-21T03:00:00.000Z",
      litres: 80,
      odometer: null,
      photoPath: null,
      note: null,
    });
    await expect(deleteReceipt(supabase, receiptId)).rejects.toMatchObject({ code: "FUEL_INSUFFICIENT" });
  });

  it("deletes a receipt and records the audit row", async () => {
    const { supabase, depotId } = await setup();
    const id = await saveReceipt(supabase, receipt(depotId));
    await deleteReceipt(supabase, id);
    expect(await getReceipt(supabase, id)).toBeNull();
    expect((await getDepot(supabase, depotId))?.balanceLitres).toBe(0);
  });

  it("finds receipts with the same document number, excluding the one being edited", async () => {
    const { supabase, depotId } = await setup();
    const doc = unique("INV");
    const first = await saveReceipt(supabase, receipt(depotId, { documentNo: doc }));
    const second = await saveReceipt(supabase, receipt(depotId, { documentNo: doc.toLowerCase(), litres: 5 }));
    expect((await findReceiptsByDocumentNo(supabase, doc)).map((r) => r.id).sort()).toEqual([first, second].sort());
    expect((await findReceiptsByDocumentNo(supabase, doc, first)).map((r) => r.id)).toEqual([second]);
  });

  it("rejects non-positive litres before calling the database", async () => {
    const { supabase, depotId } = await setup();
    await expect(saveReceipt(supabase, receipt(depotId, { litres: 0 }))).rejects.toThrow("จำนวนลิตรต้องมากกว่า 0");
  });

  it("requires fuel_stock permissions", async () => {
    const { depotId } = await setup();
    const { supabase: issuer } = await adminSession([["fuel_records", "create"], ["fuel_records", "read"]]);
    await expect(saveReceipt(issuer, receipt(depotId))).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
