"use server";

import { revalidatePath } from "next/cache";
import {
  assignVehicle,
  createVehicle,
  retireVehicle,
  unassignVehicle,
  updateVehicle,
  VEHICLE_TYPES,
  type CreateVehicleInput,
  type VehicleType,
} from "@/lib/vehicles";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/vehicles UI — thin wrappers around
 * lib/vehicles.ts, no business logic, same precedent as
 * app/admin/employees/actions.ts.
 */

export interface VehiclesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function readVehicleInput(formData: FormData): CreateVehicleInput {
  const str = (key: string) => formData.get(key)?.toString().trim() || null;
  const vehicleType = formData.get("vehicleType")?.toString() as VehicleType;

  return {
    brand: formData.get("brand")?.toString().trim() ?? "",
    model: formData.get("model")?.toString().trim() ?? "",
    licensePlate: formData.get("licensePlate")?.toString().trim() ?? "",
    vehicleType: VEHICLE_TYPES.includes(vehicleType) ? vehicleType : "sedan",
    taxExpiryDate: str("taxExpiryDate"),
    insuranceExpiryDate: str("insuranceExpiryDate"),
  };
}

export async function createVehicleAction(
  _prevState: VehiclesActionState,
  formData: FormData
): Promise<VehiclesActionState> {
  const supabase = await createServerActionSupabaseClient();

  try {
    const vehicle = await createVehicle(supabase, readVehicleInput(formData));
    revalidatePath("/admin/vehicles");
    return { notice: `เพิ่มรถ "${vehicle.brand} ${vehicle.model}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มรถได้") };
  }
}

export async function updateVehicleAction(
  _prevState: VehiclesActionState,
  formData: FormData
): Promise<VehiclesActionState> {
  const vehicleId = formData.get("vehicleId")?.toString() ?? "";
  if (!vehicleId) {
    return { error: "ไม่พบรหัสรถ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateVehicle(supabase, vehicleId, readVehicleInput(formData));
    revalidatePath("/admin/vehicles");
    return { notice: "แก้ไขข้อมูลรถเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขข้อมูลรถได้") };
  }
}

export async function assignVehicleAction(
  _prevState: VehiclesActionState,
  formData: FormData
): Promise<VehiclesActionState> {
  const vehicleId = formData.get("vehicleId")?.toString() ?? "";
  const employeeId = formData.get("employeeId")?.toString() ?? "";

  if (!vehicleId) {
    return { error: "ไม่พบรหัสรถ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    if (employeeId) {
      await assignVehicle(supabase, vehicleId, employeeId);
    } else {
      await unassignVehicle(supabase, vehicleId);
    }
    revalidatePath("/admin/vehicles");
    revalidatePath("/admin/employees");
    return { notice: employeeId ? "ผูกรถกับพนักงานเรียบร้อยแล้ว" : "เลิกผูกรถเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถบันทึกการผูกรถได้") };
  }
}

export async function retireVehicleAction(
  _prevState: VehiclesActionState,
  formData: FormData
): Promise<VehiclesActionState> {
  const vehicleId = formData.get("vehicleId")?.toString() ?? "";
  if (!vehicleId) {
    return { error: "ไม่พบรหัสรถ" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await retireVehicle(supabase, vehicleId);
    revalidatePath("/admin/vehicles");
    return { notice: "ปลดระวางรถเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถปลดระวางรถได้") };
  }
}
