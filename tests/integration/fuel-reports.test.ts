import { describe, expect, it } from "vitest";
import { listLedger, saveDepot } from "@/lib/fuel/depots";
import { saveReceipt } from "@/lib/fuel/receipts";
import { saveIssue } from "@/lib/fuel/issues";
import { monthlySummary } from "@/lib/fuel/reports";
import { listAuditLog } from "@/lib/fuel/audit";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

async function seedMonth() {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: 5000,
    lowStockLitres: 0,
    openingBalanceLitres: 100,
    isActive: true,
  });
  const base = { supplierName: null, documentNo: null, attachmentPath: null, note: null };
  // 2026-08-31 23:30 Bangkok = August; 2026-09-01 00:30 Bangkok = September
  await saveReceipt(supabase, { ...base, depotId, receivedAt: "2026-08-31T16:30:00.000Z", litres: 200, unitPrice: 30 });
  await saveReceipt(supabase, { ...base, depotId, receivedAt: "2026-08-31T17:30:00.000Z", litres: 1000, unitPrice: 31.5 });
  await saveIssue(supabase, {
    depotId,
    vehicleId: await seedVehicle(),
    employeeId: await seedPerson(),
    issuedAt: "2026-09-15T03:00:00.000Z",
    litres: 300,
    odometer: null,
    photoPath: null,
    note: null,
  });
  return { supabase, depotId };
}

describe("ledger", () => {
  it("returns newest first with a running balance that includes history before the range", async () => {
    const { supabase, depotId } = await seedMonth();
    const rows = await listLedger(supabase, {
      depotId,
      fromIso: "2026-08-31T17:00:00.000Z",
      toIso: "2026-09-30T17:00:00.000Z",
    });
    expect(rows.map((r) => [r.kind, r.deltaLitres, r.runningBalance])).toEqual([
      ["issue", -300, 1000],
      ["receipt", 1000, 1300],
    ]);
  });
});

describe("monthlySummary", () => {
  it("buckets by Bangkok month and computes the closing balance", async () => {
    const { supabase, depotId } = await seedMonth();
    const row = (await monthlySummary(supabase, "2026-09")).find((r) => r.depotId === depotId);
    expect(row).toMatchObject({ receivedLitres: 1000, receivedAmount: 31500, issuedLitres: 300, closingBalance: 1000 });
    const aug = (await monthlySummary(supabase, "2026-08")).find((r) => r.depotId === depotId);
    expect(aug).toMatchObject({ receivedLitres: 200, issuedLitres: 0, closingBalance: 300 });
  });

  it("needs both fuel_stock:read and fuel_records:read", async () => {
    const { supabase } = await adminSession([["fuel_stock", "read"]]);
    await expect(monthlySummary(supabase, "2026-09")).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("audit log", () => {
  it("lists changes with the actor name and field diff", async () => {
    const { supabase, depotId } = await seedMonth();
    const rows = await listAuditLog(supabase, {
      fromIso: new Date(Date.now() - 60_000).toISOString(),
      toIso: new Date(Date.now() + 60_000).toISOString(),
      table: "fuel_depots",
    });
    const insert = rows.find((r) => r.rowId === depotId && r.action === "insert");
    expect(insert?.changedByName).toMatch(/^fuel-owner-/);
    expect(insert?.changes.some((c) => c.field === "capacity_litres")).toBe(true);
  });

  it("hides issue audit rows from stock-only readers", async () => {
    await seedMonth();
    const { supabase } = await adminSession([["fuel_stock", "read"]]);
    const rows = await listAuditLog(supabase, {
      fromIso: new Date(Date.now() - 60_000).toISOString(),
      toIso: new Date(Date.now() + 60_000).toISOString(),
    });
    expect(rows.some((r) => r.tableName === "fuel_issues")).toBe(false);
  });
});
