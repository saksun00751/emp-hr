import { describe, expect, it } from "vitest";
import { GET as historyRoute } from "@/app/api/employee-app/fuel/issues/route";
import { GET as vehiclesRoute } from "@/app/api/employee-app/fuel/vehicles/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

/** A decimal odometer (numeric(12,1), enterable in back office) must reach the app as whole km. */
const authed = (url: string, token: string) => new Request(url, { headers: { authorization: `Bearer ${token}` } });

describe("Employee App fuel payloads: decimal odometer", () => {
  it("floors lastOdometer on /fuel/vehicles and odometer on /fuel/issues", async () => {
    const admin = createServiceRoleSupabaseClient();
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await admin.from("vehicles").update({ assigned_employee_id: personId }).eq("id", vehicleId);
    const { data: depot, error: depotError } = await admin
      .from("fuel_depots")
      .insert({
        name: unique("คลัง"),
        fuel_type_id: await seedFuelType(),
        capacity_litres: 1000,
        low_stock_litres: 10,
        opening_balance_litres: 100,
      })
      .select("id")
      .single();
    expect(depotError).toBeNull();
    const { error } = await admin.from("fuel_issues").insert({
      depot_id: depot!.id,
      vehicle_id: vehicleId,
      employee_id: personId,
      litres: 40,
      odometer: 48210.5,
      issued_at: new Date().toISOString(),
    });
    expect(error).toBeNull();
    const token = await signEmployeeAppAccessToken(personId);

    const vehicles = await (await vehiclesRoute(authed("http://localhost/api/employee-app/fuel/vehicles", token))).json();
    expect(vehicles.data.find((v: { id: string }) => v.id === vehicleId).lastOdometer).toBe(48210);

    const history = await (await historyRoute(authed("http://localhost/api/employee-app/fuel/issues", token))).json();
    const item = history.data.items.find((i: { vehicleId: string }) => i.vehicleId === vehicleId);
    expect(item.odometer).toBe(48210);
  });
});
