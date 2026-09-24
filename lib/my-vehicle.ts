import { latestOdometer } from "./fuel/app-issues";
import { bangkokToday } from "./repairs";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Employee App "My vehicle" (docs/superpowers/specs/2026-09-25-my-vehicle-real-data-design.md):
 * the caller's assigned vehicle with the latest odometer and its repair
 * history in one payload. Keyed by the `personId` of a verified Employee App
 * token, service-role reads (same posture as lib/repairs.ts). Repair history
 * is the vehicle's, so it includes requests filed by earlier drivers.
 */

export interface MyVehicleRepairItem {
  id: string;
  requestNo: number;
  itemName: string;
  description: string;
  /** `YYYY-MM-DD` (Bangkok). */
  repairDate: string;
  status: string;
  cost: number;
}

export interface MyVehicle {
  id: string;
  licensePlate: string;
  brand: string;
  model: string;
  type: string | null;
  assignedTo: string | null;
  taxExpiryDate: string | null;
  insuranceExpiryDate: string | null;
  lastOdometer: number | null;
  lastOdometerAt: string | null;
  repairs: {
    yearCount: number;
    yearCost: number;
    recent: MyVehicleRepairItem[];
  };
}

const RECENT_REPAIRS = 20;

interface YearRow {
  repair_date: string;
  status: string;
  cost: number | string;
}

/** Approved repairs dated in `year` (`"2026"`): how many, and the total baht (rounded to satang). */
export function summarizeYearRepairs(rows: YearRow[], year: string): { yearCount: number; yearCost: number } {
  const counted = rows.filter((r) => r.status === "approved" && r.repair_date.startsWith(`${year}-`));
  const total = counted.reduce((sum, r) => sum + Number(r.cost), 0);
  return { yearCount: counted.length, yearCost: Math.round(total * 100) / 100 };
}

interface VehicleRow {
  id: string;
  license_plate: string;
  brand: string;
  model: string;
  tax_expiry_date: string | null;
  insurance_expiry_date: string | null;
  vehicle_types: { name: string } | { name: string }[] | null;
}

interface RecentRow {
  id: string;
  request_no: number | string;
  item_name: string;
  description: string;
  repair_date: string;
  status: string;
  cost: number | string;
}

/** The active vehicle assigned to `personId`, or null when there is none. */
export async function getMyVehicle(personId: string, now: Date = new Date()): Promise<MyVehicle | null> {
  const admin = createServiceRoleSupabaseClient();

  const { data, error } = await admin
    .from("vehicles")
    .select("id, license_plate, brand, model, tax_expiry_date, insurance_expiry_date, vehicle_types ( name )")
    .eq("assigned_employee_id", personId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const vehicle = data as unknown as VehicleRow;

  const year = bangkokToday(now).slice(0, 4);
  const [person, odometer, yearRows, recentRows] = await Promise.all([
    admin.from("people").select("first_name, last_name").eq("id", personId).maybeSingle(),
    latestOdometer(vehicle.id),
    admin
      .from("repair_requests")
      .select("repair_date, status, cost")
      .eq("vehicle_id", vehicle.id)
      .eq("status", "approved")
      .gte("repair_date", `${year}-01-01`)
      .lte("repair_date", `${year}-12-31`),
    admin
      .from("repair_requests")
      .select("id, request_no, item_name, description, repair_date, status, cost")
      .eq("vehicle_id", vehicle.id)
      .order("repair_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(RECENT_REPAIRS),
  ]);
  if (person.error) throw new Error(person.error.message);
  if (yearRows.error) throw new Error(yearRows.error.message);
  if (recentRows.error) throw new Error(recentRows.error.message);

  const type = Array.isArray(vehicle.vehicle_types) ? vehicle.vehicle_types[0] : vehicle.vehicle_types;

  return {
    id: vehicle.id,
    licensePlate: vehicle.license_plate,
    brand: vehicle.brand,
    model: vehicle.model,
    type: type?.name ?? null,
    assignedTo: person.data ? `${person.data.first_name} ${person.data.last_name}`.trim() : null,
    taxExpiryDate: vehicle.tax_expiry_date,
    insuranceExpiryDate: vehicle.insurance_expiry_date,
    // odometer is numeric(12,1): whole km only, so the app's integer field never sees a decimal.
    lastOdometer: odometer ? Math.floor(odometer.odometer) : null,
    lastOdometerAt: odometer?.at ?? null,
    repairs: {
      ...summarizeYearRepairs((yearRows.data ?? []) as YearRow[], year),
      recent: ((recentRows.data ?? []) as RecentRow[]).map((r) => ({
        id: r.id,
        requestNo: Number(r.request_no),
        itemName: r.item_name,
        description: r.description,
        repairDate: r.repair_date,
        status: r.status,
        cost: Number(r.cost),
      })),
    },
  };
}
