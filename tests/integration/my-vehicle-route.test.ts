import { describe, expect, it } from "vitest";
import { GET as mineRoute } from "@/app/api/employee-app/vehicle/mine/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { bangkokToday } from "@/lib/repairs";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { seedPerson, seedVehicle, unique } from "./fuel-helpers";
import { seedCatalog } from "./vehicle-catalog-helpers";

/** HTTP contract of GET /api/employee-app/vehicle/mine. Local Supabase only. */
const URL_ = "http://localhost/api/employee-app/vehicle/mine";
const admin = () => createServiceRoleSupabaseClient();

const authed = (token: string) => new Request(URL_, { headers: { authorization: `Bearer ${token}` } });

async function assign(vehicleId: string, personId: string) {
  const { error } = await admin().from("vehicles").update({ assigned_employee_id: personId }).eq("id", vehicleId);
  if (error) throw error;
}

async function seedRepairType() {
  const { data, error } = await admin().from("repair_types").insert({ name: unique("ซ่อม") }).select("id").single();
  if (error || !data) throw error ?? new Error("seed repair type failed");
  return data.id as string;
}

async function seedRepair(opts: {
  personId: string;
  vehicleId: string;
  typeId: string;
  status: string;
  cost: number;
  repairDate: string;
  itemName?: string;
}) {
  const { error } = await admin().from("repair_requests").insert({
    person_id: opts.personId,
    vehicle_id: opts.vehicleId,
    repair_type_id: opts.typeId,
    item_name: opts.itemName ?? "ยางแตก",
    description: "ทดสอบ",
    status: opts.status,
    cost: opts.cost,
    repair_date: opts.repairDate,
  });
  if (error) throw error;
}

describe("GET /vehicle/mine", () => {
  it("returns 401 without a token", async () => {
    const response = await mineRoute(new Request(URL_));
    expect(response.status).toBe(401);
  });

  it("returns data:null when no vehicle is assigned", async () => {
    const personId = await seedPerson();
    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: null });
  });

  it("returns the assigned vehicle with catalog names, no odometer and empty repairs", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);
    const catalog = await seedCatalog({ typeName: unique("ชนิด"), brandName: unique("ยี่ห้อ"), modelName: unique("รุ่น") });
    const { data: row, error } = await admin()
      .from("vehicles")
      .update({ type_id: catalog.typeId, brand_id: catalog.brandId, model_id: catalog.modelId })
      .eq("id", vehicleId)
      .select("license_plate")
      .single();
    if (error || !row) throw error ?? new Error("link catalog failed");

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    expect(data).toMatchObject({
      id: vehicleId,
      licensePlate: row.license_plate,
      type: catalog.typeName,
      brand: catalog.brandName,
      model: catalog.modelName,
      lastOdometer: null,
      lastOdometerAt: null,
      repairs: { yearCount: 0, yearCost: 0, recent: [] },
    });
    expect(data.assignedTo).toContain("ทดสอบ");
  });

  it("counts only approved repairs of the current year but lists recent ones of any status", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);
    const typeId = await seedRepairType();
    const year = Number(bangkokToday().slice(0, 4));

    await seedRepair({ personId, vehicleId, typeId, status: "approved", cost: 450, repairDate: `${year}-01-10` });
    await seedRepair({ personId, vehicleId, typeId, status: "pending", cost: 999, repairDate: `${year}-01-11` });
    await seedRepair({ personId, vehicleId, typeId, status: "approved", cost: 5000, repairDate: `${year - 1}-12-31` });

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    expect(data.repairs.yearCount).toBe(1);
    expect(data.repairs.yearCost).toBe(450);
    expect(data.repairs.recent).toHaveLength(3);
    expect(data.repairs.recent[0]).toMatchObject({ repairDate: `${year}-01-11`, status: "pending", cost: 999 });
  });

  it("returns the latest fuel odometer", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);
    const { data: fuelType } = await admin().from("fuel_types").insert({ name: unique("ดีเซล") }).select("id").single();
    const { data: depot } = await admin()
      .from("fuel_depots")
      .insert({ name: unique("คลัง"), fuel_type_id: fuelType!.id, capacity_litres: 1000, low_stock_litres: 10, opening_balance_litres: 100 })
      .select("id")
      .single();
    const { error } = await admin().from("fuel_issues").insert({
      depot_id: depot!.id,
      vehicle_id: vehicleId,
      employee_id: personId,
      litres: 40,
      odometer: 48210.5,
      issued_at: new Date().toISOString(),
    });
    expect(error).toBeNull();

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    // a decimal reading (numeric(12,1)) is floored to whole km so the app's Long field can decode it
    expect(data.lastOdometer).toBe(48210);
    expect(typeof data.lastOdometerAt).toBe("string");
  });

  it("ignores a retired vehicle", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle(false);
    await assign(vehicleId, personId);
    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    expect(await response.json()).toEqual({ data: null });
  });
});
