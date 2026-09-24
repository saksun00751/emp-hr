import { describe, expect, it } from "vitest";
import { listLinkableVehicles, saveDepot } from "@/lib/fuel/depots";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedVehicle, unique } from "./fuel-helpers";

const depotInput = (fuelTypeId: string, vehicleId: string | null) => ({
  name: unique("คลัง"),
  fuelTypeId,
  capacityLitres: 1000,
  lowStockLitres: 0,
  openingBalanceLitres: 0,
  isActive: true,
  vehicleId,
});

describe("listLinkableVehicles", () => {
  it("offers free active vehicles plus the depot's own, never another depot's or retired ones", async () => {
    const { supabase } = await ownerSession();
    const type = await seedFuelType();
    const free = await seedVehicle();
    const retired = await seedVehicle(false);
    const mine = await seedVehicle();
    const others = await seedVehicle();
    const depotId = await saveDepot(supabase, depotInput(type, mine));
    await saveDepot(supabase, depotInput(type, others));

    const forNew = (await listLinkableVehicles(supabase)).map((v) => v.id);
    expect(forNew).toContain(free);
    expect(forNew).not.toContain(retired);
    expect(forNew).not.toContain(mine);
    expect(forNew).not.toContain(others);

    const forEdit = (await listLinkableVehicles(supabase, depotId)).map((v) => v.id);
    expect(forEdit).toContain(mine);
    expect(forEdit).toContain(free);
    expect(forEdit).not.toContain(others);
  });

  it("requires fuel_stock:read", async () => {
    const { supabase } = await adminSession([["fuel_records", "read"]]);
    await expect(listLinkableVehicles(supabase)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
