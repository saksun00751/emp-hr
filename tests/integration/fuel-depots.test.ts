import { describe, expect, it } from "vitest";
import { deleteFuelType, listFuelTypes, saveFuelType } from "@/lib/fuel/fuel-types";
import { deleteDepot, getDepot, listDepots, saveDepot, setDepotActive } from "@/lib/fuel/depots";
import { saveReceipt } from "@/lib/fuel/receipts";
import { FuelError } from "@/lib/fuel/errors";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { adminSession, ownerSession, seedFuelType, unique } from "./fuel-helpers";

const depotInput = (fuelTypeId: string, overrides: Partial<Parameters<typeof saveDepot>[1]> = {}) => ({
  name: unique("คลัง"),
  fuelTypeId,
  capacityLitres: 1000,
  lowStockLitres: 100,
  openingBalanceLitres: 200,
  isActive: true,
  ...overrides,
});

describe("fuel types", () => {
  it("creates, renames and deletes a fuel type", async () => {
    const { supabase } = await ownerSession();
    const id = await saveFuelType(supabase, { name: unique("แก๊สโซฮอล์"), isActive: true });
    await saveFuelType(supabase, { id, name: "เปลี่ยนชื่อ " + id.slice(0, 4), isActive: true });
    expect((await listFuelTypes(supabase)).find((t) => t.id === id)?.name).toMatch(/^เปลี่ยนชื่อ/);
    await deleteFuelType(supabase, id);
    expect((await listFuelTypes(supabase, { includeInactive: true })).some((t) => t.id === id)).toBe(false);
  });

  it("refuses to delete a fuel type used by a depot", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    await saveDepot(supabase, depotInput(typeId));
    await expect(deleteFuelType(supabase, typeId)).rejects.toMatchObject({ code: "FUEL_TYPE_IN_USE" });
  });
});

describe("depots", () => {
  it("creates a depot and reports its balance", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const id = await saveDepot(supabase, depotInput(typeId, { openingBalanceLitres: 50 }));
    const depot = await getDepot(supabase, id);
    expect(depot).toMatchObject({ balanceLitres: 50, capacityLitres: 1000, isLow: true, isActive: true });
    expect((await listDepots(supabase)).some((d) => d.id === id)).toBe(true);
  });

  it("rejects an opening balance above capacity", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    await expect(
      saveDepot(supabase, depotInput(typeId, { capacityLitres: 100, openingBalanceLitres: 150 }))
    ).rejects.toMatchObject({ code: "FUEL_OVER_CAPACITY" });
  });

  it("rejects shrinking capacity below the current balance", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const input = depotInput(typeId, { openingBalanceLitres: 500 });
    const id = await saveDepot(supabase, input);
    await expect(saveDepot(supabase, { ...input, id, capacityLitres: 400 })).rejects.toBeInstanceOf(FuelError);
  });

  it("locks the fuel type once the depot has records, and blocks delete", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const otherTypeId = await seedFuelType();
    const input = depotInput(typeId);
    const id = await saveDepot(supabase, input);
    await saveReceipt(supabase, {
      depotId: id,
      receivedAt: new Date().toISOString(),
      litres: 10,
      unitPrice: 30,
      supplierName: null,
      documentNo: null,
      attachmentPath: null,
      note: null,
    });
    await expect(saveDepot(supabase, { ...input, id, fuelTypeId: otherTypeId })).rejects.toMatchObject({
      code: "FUEL_TYPE_LOCKED",
    });
    await expect(deleteDepot(supabase, id)).rejects.toMatchObject({ code: "FUEL_DEPOT_HAS_RECORDS" });
  });

  it("deletes an empty depot and deactivates/reactivates a depot", async () => {
    const { supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const emptyId = await saveDepot(supabase, depotInput(typeId));
    await deleteDepot(supabase, emptyId);
    expect(await getDepot(supabase, emptyId)).toBeNull();

    const id = await saveDepot(supabase, depotInput(typeId));
    await setDepotActive(supabase, id, false);
    expect((await listDepots(supabase)).some((d) => d.id === id)).toBe(false);
    expect((await listDepots(supabase, { includeInactive: true })).some((d) => d.id === id)).toBe(true);
    await setDepotActive(supabase, id, true);
    expect((await getDepot(supabase, id))?.isActive).toBe(true);
  });

  it("writes audit rows with the acting admin", async () => {
    const { id: ownerId, supabase } = await ownerSession();
    const typeId = await seedFuelType();
    const input = depotInput(typeId);
    const depotId = await saveDepot(supabase, input);
    await saveDepot(supabase, { ...input, id: depotId, lowStockLitres: 150 });
    const { data } = await createServiceRoleSupabaseClient()
      .from("fuel_audit_log")
      .select("action, changed_by, old_data, new_data")
      .eq("table_name", "fuel_depots")
      .eq("row_id", depotId)
      .order("id");
    expect(data?.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(data?.every((r) => r.changed_by === ownerId)).toBe(true);
    expect(Number(data?.[1].old_data.low_stock_litres)).toBe(100);
    expect(Number(data?.[1].new_data.low_stock_litres)).toBe(150);
  });

  it("enforces fuel_stock permissions", async () => {
    const { supabase: reader } = await adminSession([["fuel_records", "read"]]);
    await expect(listDepots(reader)).resolves.toBeInstanceOf(Array);
    await expect(saveDepot(reader, depotInput(await seedFuelType()))).rejects.toBeInstanceOf(PermissionDeniedError);

    const { supabase: nobody } = await adminSession([]);
    await expect(listDepots(nobody)).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("RLS hides depots from an admin without fuel grants even through a raw query", async () => {
    const { supabase: owner } = await ownerSession();
    await saveDepot(owner, depotInput(await seedFuelType()));
    const { supabase: nobody } = await adminSession([]);
    const { data } = await nobody.from("fuel_depots").select("id");
    expect(data ?? []).toEqual([]);
    const { error } = await nobody.rpc("fuel_delete_depot", { p_actor: null, p_id: crypto.randomUUID() });
    expect(error).not.toBeNull();
  });
});
