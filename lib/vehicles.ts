import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { removeVehiclePhoto, uploadVehiclePhoto } from "./vehicle-photos";

export { PermissionDeniedError } from "./permissions";

/**
 * Company Vehicles (.scratch/company-vehicles/spec.md; CONTEXT.md: Vehicle,
 * Vehicle Assignment; ADR-0005). Gated by the standalone `vehicles`
 * permission-matrix resource, same two-layer pattern as
 * `lib/departments.ts`: `requireCan` here, `vehicles_*` RLS as the second
 * gate on the caller's own client. Writes route through the service-role
 * client for the same SELECT-visibility-on-RETURNING reason documented in
 * `lib/employees.ts`'s module docstring.
 *
 * Assignment (ADR-0005) is a pointer on the Vehicle
 * (`assigned_employee_id`), not on the Employee, and no history of past
 * assignments is kept — reassigning simply overwrites the pointer.
 */
function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "vehicles", action);
}

export interface Vehicle {
  id: string;
  /** Legacy text, kept in sync with the catalog by DB triggers. */
  brand: string;
  model: string;
  licensePlate: string;
  brandId: string | null;
  modelId: string | null;
  typeId: string | null;
  /** Null for a vehicle that predates the type catalog and has no type set. */
  typeName: string | null;
  taxExpiryDate: string | null;
  insuranceExpiryDate: string | null;
  isActive: boolean;
  assignedEmployeeId: string | null;
  /** Object path in the `vehicle-photos` bucket. */
  photoPath: string | null;
}

const VEHICLE_COLUMNS =
  "id, brand, model, license_plate, brand_id, model_id, type_id, tax_expiry_date, insurance_expiry_date, is_active, assigned_employee_id, photo_path, vehicle_types ( name )";

interface VehicleRow {
  id: string;
  brand: string;
  model: string;
  license_plate: string;
  brand_id: string | null;
  model_id: string | null;
  type_id: string | null;
  tax_expiry_date: string | null;
  insurance_expiry_date: string | null;
  is_active: boolean;
  assigned_employee_id: string | null;
  photo_path: string | null;
  vehicle_types: { name: string } | { name: string }[] | null;
}

function toVehicle(row: VehicleRow): Vehicle {
  const type = Array.isArray(row.vehicle_types) ? row.vehicle_types[0] : row.vehicle_types;
  return {
    id: row.id,
    brand: row.brand,
    model: row.model,
    licensePlate: row.license_plate,
    brandId: row.brand_id,
    modelId: row.model_id,
    typeId: row.type_id,
    typeName: type?.name ?? null,
    taxExpiryDate: row.tax_expiry_date,
    insuranceExpiryDate: row.insurance_expiry_date,
    isActive: row.is_active,
    assignedEmployeeId: row.assigned_employee_id,
    photoPath: row.photo_path,
  };
}

export interface CreateVehicleInput {
  brandId: string;
  modelId: string;
  typeId: string;
  licensePlate: string;
  taxExpiryDate?: string | null;
  insuranceExpiryDate?: string | null;
  photo?: File | null;
}

export type UpdateVehicleInput = CreateVehicleInput & {
  /** Drops the current photo; ignored when a new `photo` is given. */
  removePhoto?: boolean;
};

function requireVehicleFields(input: CreateVehicleInput) {
  const licensePlate = input.licensePlate.trim();

  if (!input.brandId) throw new Error("กรุณาเลือกยี่ห้อรถ");
  if (!input.modelId) throw new Error("กรุณาเลือกรุ่นรถ");
  if (!input.typeId) throw new Error("กรุณาเลือกประเภทรถ");
  if (!licensePlate) throw new Error("กรุณากรอกทะเบียนรถ");

  return { licensePlate };
}

/** Maps a failed insert/update to a Thai message; `fallback` is used for unknown errors. */
function vehicleWriteError(error: { code?: string; message: string } | null, fallback: string): Error {
  if (error?.code === "23505") return new Error("ทะเบียนรถนี้ถูกใช้งานอยู่แล้ว");
  if (error?.code === "22P02") return new Error("ข้อมูลประเภท ยี่ห้อ หรือรุ่นไม่ถูกต้อง");
  // The CHECK vehicles_model_requires_brand (23514) is unreachable here: brandId is required whenever modelId is.
  if (error?.code === "23503") {
    return new Error(
      error.message.includes("vehicles_brand_model_fk")
        ? "รุ่นรถไม่ตรงกับยี่ห้อที่เลือก"
        : "ไม่พบประเภท ยี่ห้อ หรือรุ่นที่เลือก"
    );
  }
  return new Error(error?.message ?? fallback);
}

/** Lists every active Vehicle. Requires `vehicles:read`. */
export async function listVehicles(supabase: SupabaseClient): Promise<Vehicle[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("vehicles")
    .select(VEHICLE_COLUMNS)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as unknown as VehicleRow[]).map(toVehicle);
}

/** Reads a single Vehicle by id. Requires `vehicles:read`. */
export async function getVehicle(
  supabase: SupabaseClient,
  id: string
): Promise<Vehicle | null> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("vehicles")
    .select(VEHICLE_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? toVehicle(data as unknown as VehicleRow) : null;
}

/** Creates a new Vehicle, unassigned. Requires `vehicles:create`. */
export async function createVehicle(
  supabase: SupabaseClient,
  input: CreateVehicleInput
): Promise<Vehicle> {
  await requireCan(supabase, "create");

  const { licensePlate } = requireVehicleFields(input);

  const photoPath = input.photo ? await uploadVehiclePhoto(input.photo) : null;

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("vehicles")
    .insert({
      photo_path: photoPath,
      license_plate: licensePlate,
      brand_id: input.brandId,
      model_id: input.modelId,
      type_id: input.typeId,
      tax_expiry_date: input.taxExpiryDate ?? null,
      insurance_expiry_date: input.insuranceExpiryDate ?? null,
    })
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    await removeVehiclePhoto(photoPath);
    throw vehicleWriteError(error, "ไม่สามารถเพิ่มรถได้");
  }

  return toVehicle(data as unknown as VehicleRow);
}

/** Updates a Vehicle's details (not its assignment — see `assignVehicle`). Requires `vehicles:update`. */
export async function updateVehicle(
  supabase: SupabaseClient,
  id: string,
  input: UpdateVehicleInput
): Promise<Vehicle> {
  await requireCan(supabase, "update");

  const { licensePlate } = requireVehicleFields(input);

  const serviceRole = createServiceRoleSupabaseClient();

  // undefined leaves the column alone; null clears it.
  let photoPath: string | null | undefined;
  let previousPath: string | null = null;
  if (input.photo || input.removePhoto) {
    const { data: current, error: readError } = await serviceRole
      .from("vehicles")
      .select("photo_path")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!current) throw new Error("ไม่พบรถคันนี้");
    previousPath = current.photo_path;
    photoPath = input.photo ? await uploadVehiclePhoto(input.photo) : null;
  }

  const { data, error } = await serviceRole
    .from("vehicles")
    .update({
      photo_path: photoPath,
      license_plate: licensePlate,
      brand_id: input.brandId,
      model_id: input.modelId,
      type_id: input.typeId,
      tax_expiry_date: input.taxExpiryDate ?? null,
      insurance_expiry_date: input.insuranceExpiryDate ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    await removeVehiclePhoto(photoPath);
    throw vehicleWriteError(error, "ไม่พบรถคันนี้");
  }

  // Only after the row no longer points at it.
  await removeVehiclePhoto(previousPath);

  return toVehicle(data as unknown as VehicleRow);
}

/**
 * Retires a Vehicle (`is_active = false`, never a hard delete). Requires
 * `vehicles:delete`, and is rejected while the Vehicle is still assigned
 * to an Employee — the caller must `unassignVehicle` first (spec's Vehicle
 * ↔ Employee assignment section).
 */
export async function retireVehicle(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data: current, error: readError } = await serviceRole
    .from("vehicles")
    .select("assigned_employee_id")
    .eq("id", id)
    .maybeSingle();

  if (readError) {
    throw new Error(readError.message);
  }
  if (!current) {
    throw new Error("ไม่พบรถคันนี้");
  }
  if (current.assigned_employee_id) {
    throw new Error("กรุณาเลิกผูกพนักงานก่อนปลดระวางรถคันนี้");
  }

  const { error } = await serviceRole
    .from("vehicles")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Assigns a Vehicle to an Employee — also how a Vehicle is *re*assigned
 * (call again with a different `employeeId`), in a single step. Requires
 * `vehicles:update`. Rejected if `employeeId` already has a different
 * Vehicle assigned (the `vehicles_assigned_employee_id_key` partial unique
 * index) — the caller must unassign that one first; this never
 * auto-swaps.
 */
export async function assignVehicle(
  supabase: SupabaseClient,
  vehicleId: string,
  employeeId: string
): Promise<Vehicle> {
  await requireCan(supabase, "update");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("vehicles")
    .update({ assigned_employee_id: employeeId, updated_at: new Date().toISOString() })
    .eq("id", vehicleId)
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new Error("พนักงานคนนี้มีรถคันอื่นผูกอยู่แล้ว กรุณาเลิกผูกคันเดิมก่อน");
    }
    if (error?.code === "23503") {
      throw new Error("ไม่พบพนักงานที่เลือก");
    }
    throw new Error(error?.message ?? "ไม่พบรถคันนี้");
  }

  return toVehicle(data as unknown as VehicleRow);
}

/** Unassigns a Vehicle, leaving it available. Requires `vehicles:update`. */
export async function unassignVehicle(
  supabase: SupabaseClient,
  vehicleId: string
): Promise<Vehicle> {
  await requireCan(supabase, "update");

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("vehicles")
    .update({ assigned_employee_id: null, updated_at: new Date().toISOString() })
    .eq("id", vehicleId)
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่พบรถคันนี้");
  }

  return toVehicle(data as unknown as VehicleRow);
}

/**
 * The Vehicle (if any) currently assigned to a given Employee — for the
 * read-only display on the Employee's own detail/edit page (spec story
 * 17). Deliberately routed through the *caller's own* client with no
 * `requireCan` gate of its own: same silent-degrade-if-inaccessible
 * behavior as an embedded Department name on an Employment row, rather
 * than a second permission check layered on top of `employees:read`.
 */
export async function getAssignedVehicleForEmployee(
  supabase: SupabaseClient,
  employeeId: string
): Promise<Pick<Vehicle, "id" | "brand" | "model" | "licensePlate"> | null> {
  const { data, error } = await supabase
    .from("vehicles")
    .select("id, brand, model, license_plate")
    .eq("assigned_employee_id", employeeId)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    return null;
  }

  return data
    ? { id: data.id, brand: data.brand, model: data.model, licensePlate: data.license_plate }
    : null;
}
