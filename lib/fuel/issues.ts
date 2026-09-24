import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel, serviceRole } from "./access";
import { computeConsumption, type ConsumptionRow } from "./consumption";

export interface FuelIssue {
  id: string;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  /** Photos 2 and 3 (Employee App only). Read-only here. */
  extraPhotoPaths: string[];
  meterBefore: number | null;
  meterAfter: number | null;
  recordedVia: "admin" | "app";
  note: string | null;
}

export interface SaveIssueInput {
  id?: string | null;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  /** ISO timestamp */
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  note: string | null;
}

export interface VehicleOption {
  id: string;
  label: string;
  assignedEmployeeId: string | null;
}

export interface EmployeeOption {
  id: string;
  name: string;
}

export interface VehicleHistoryRow extends ConsumptionRow {
  depotName: string;
  employeeName: string;
}

const COLUMNS = "id, depot_id, vehicle_id, employee_id, issued_at, litres, odometer, photo_path, note, extra_photo_paths, meter_before, meter_after, recorded_via";

interface IssueRow {
  id: string;
  depot_id: string;
  vehicle_id: string;
  employee_id: string;
  issued_at: string;
  litres: number;
  odometer: number | null;
  photo_path: string | null;
  note: string | null;
  extra_photo_paths: string[] | null;
  meter_before: number | null;
  meter_after: number | null;
  recorded_via: "admin" | "app";
}

function toIssue(row: IssueRow): FuelIssue {
  return {
    id: row.id,
    depotId: row.depot_id,
    vehicleId: row.vehicle_id,
    employeeId: row.employee_id,
    issuedAt: row.issued_at,
    litres: Number(row.litres),
    odometer: row.odometer === null ? null : Number(row.odometer),
    photoPath: row.photo_path,
    extraPhotoPaths: row.extra_photo_paths ?? [],
    meterBefore: row.meter_before === null ? null : Number(row.meter_before),
    meterAfter: row.meter_after === null ? null : Number(row.meter_after),
    recordedVia: row.recorded_via,
    note: row.note,
  };
}

function personName(p: { first_name: string | null; last_name: string | null; nickname?: string | null } | null) {
  if (!p) return "";
  const full = [p.first_name, p.last_name].filter(Boolean).join(" ");
  return p.nickname ? `${full} (${p.nickname})` : full;
}

export async function getIssue(supabase: SupabaseClient, id: string): Promise<FuelIssue | null> {
  await requireFuel(supabase, "fuel_records", "read");
  const { data, error } = await supabase.from("fuel_issues").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toIssue(data as IssueRow) : null;
}

export async function saveIssue(supabase: SupabaseClient, input: SaveIssueInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_records", input.id ? "update" : "create");
  if (!input.depotId) throw new Error("กรุณาเลือกคลัง");
  if (!input.vehicleId) throw new Error("กรุณาเลือกรถ");
  if (!input.employeeId) throw new Error("กรุณาเลือกผู้รับน้ำมัน");
  if (!input.issuedAt || Number.isNaN(Date.parse(input.issuedAt))) throw new Error("กรุณาระบุวันเวลาที่เติม");
  if (!Number.isFinite(input.litres) || input.litres <= 0) throw new Error("จำนวนลิตรต้องมากกว่า 0");
  if (input.odometer !== null && (!Number.isFinite(input.odometer) || input.odometer < 0)) {
    throw new Error("เลขไมล์ต้องไม่ติดลบ");
  }

  return callFuelRpc<string>("fuel_save_issue", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_vehicle_id: input.vehicleId,
    p_employee_id: input.employeeId,
    p_issued_at: input.issuedAt,
    p_litres: input.litres,
    p_odometer: input.odometer,
    p_photo_path: input.photoPath,
    p_note: input.note,
  });
}

export async function deleteIssue(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_records", "delete");
  await callFuelRpc<null>("fuel_delete_issue", { p_actor: actor, p_id: id });
}

/**
 * Vehicles and employees for the issue modal and the vehicle history picker.
 * Read with the service role after the `fuel_records:read` gate, because an
 * issuer is not guaranteed `vehicles:read` / `employees:read`.
 */
export async function listIssueFormOptions(
  supabase: SupabaseClient
): Promise<{ vehicles: VehicleOption[]; employees: EmployeeOption[] }> {
  await requireFuel(supabase, "fuel_records", "read");
  const admin = serviceRole();
  const [vehicles, people] = await Promise.all([
    admin
      .from("vehicles")
      .select("id, license_plate, brand, model, assigned_employee_id")
      .eq("is_active", true)
      .order("license_plate"),
    admin
      .from("people")
      .select("id, first_name, last_name, nickname")
      .is("anonymized_at", null)
      .order("first_name"),
  ]);
  if (vehicles.error) throw new Error(vehicles.error.message);
  if (people.error) throw new Error(people.error.message);

  return {
    vehicles: (vehicles.data ?? []).map((v) => ({
      id: v.id,
      label: `${v.license_plate} · ${v.brand} ${v.model}`,
      assignedEmployeeId: v.assigned_employee_id,
    })),
    employees: (people.data ?? []).map((p) => ({ id: p.id, name: personName(p) })),
  };
}

/** Latest recorded odometer for a vehicle, optionally ignoring the issue being edited. */
export async function getLastOdometer(
  supabase: SupabaseClient,
  vehicleId: string,
  excludeIssueId?: string | null
): Promise<number | null> {
  await requireFuel(supabase, "fuel_records", "read");
  let query = supabase
    .from("fuel_issues")
    .select("odometer")
    .eq("vehicle_id", vehicleId)
    .not("odometer", "is", null)
    .order("issued_at", { ascending: false })
    .limit(1);
  if (excludeIssueId) query = query.neq("id", excludeIssueId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data?.[0] ? Number(data[0].odometer) : null;
}

/** Issues for one vehicle in [fromIso, toIso), oldest first, with consumption figures. */
export async function listVehicleHistory(
  supabase: SupabaseClient,
  vehicleId: string,
  range: { fromIso: string; toIso: string }
): Promise<VehicleHistoryRow[]> {
  await requireFuel(supabase, "fuel_records", "read");

  const [rows, prior] = await Promise.all([
    supabase
      .from("fuel_issues")
      .select("id, issued_at, litres, odometer, employee_id, fuel_depots(name)")
      .eq("vehicle_id", vehicleId)
      .gte("issued_at", range.fromIso)
      .lt("issued_at", range.toIso)
      .order("issued_at", { ascending: true }),
    supabase
      .from("fuel_issues")
      .select("odometer")
      .eq("vehicle_id", vehicleId)
      .lt("issued_at", range.fromIso)
      .not("odometer", "is", null)
      .order("issued_at", { ascending: false })
      .limit(1),
  ]);
  if (rows.error) throw new Error(rows.error.message);
  if (prior.error) throw new Error(prior.error.message);

  const data = (rows.data ?? []) as unknown as Array<{
    id: string;
    issued_at: string;
    litres: number;
    odometer: number | null;
    employee_id: string;
    fuel_depots: { name: string } | null;
  }>;

  const employeeIds = [...new Set(data.map((r) => r.employee_id))];
  const names = new Map<string, string>();
  if (employeeIds.length) {
    const { data: people, error } = await serviceRole()
      .from("people")
      .select("id, first_name, last_name, nickname")
      .in("id", employeeIds);
    if (error) throw new Error(error.message);
    for (const p of people ?? []) names.set(p.id, personName(p));
  }

  const consumption = computeConsumption(
    data.map((r) => ({
      id: r.id,
      issuedAt: r.issued_at,
      litres: Number(r.litres),
      odometer: r.odometer === null ? null : Number(r.odometer),
    })),
    prior.data?.[0] ? Number(prior.data[0].odometer) : null
  );

  return consumption.map((row, i) => ({
    ...row,
    depotName: data[i].fuel_depots?.name ?? "",
    employeeName: names.get(data[i].employee_id) ?? "",
  }));
}
