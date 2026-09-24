import { serviceRole } from "./access";
import { AppFuelError } from "./app-errors";
import { listAppDepots, type AppDepot } from "./app-issues";

/**
 * Depot keepers in the Employee App (docs/superpowers/specs/2026-09-25-fuel-depot-keepers-design.md,
 * ADR-0013): employees an admin listed in `fuel_depots.keeper_person_ids`.
 */

/** The active depots the caller keeps, sorted by name. Empty when none: that decides the app menu. */
export async function listKeptDepots(personId: string): Promise<AppDepot[]> {
  return listAppDepots({ keeperPersonId: personId });
}

export interface KeptDepot {
  id: string;
  name: string;
  fuelTypeId: string;
  isActive: boolean;
}

export function inactiveDepot(name: string): AppFuelError {
  return new AppFuelError("depot_inactive", `คลัง "${name}" ถูกปิดใช้งานแล้ว`, 422);
}

/**
 * Returns the depot when the caller keeps it (active or not: the database
 * rules decide what an inactive depot may do). Throws 403 `not_depot_keeper`
 * for an unknown depot or one the caller does not keep.
 */
export async function assertKeeper(personId: string, depotId: string): Promise<KeptDepot> {
  const { data, error } = await serviceRole()
    .from("fuel_depots")
    .select("id, name, fuel_type_id, is_active")
    .eq("id", depotId)
    .contains("keeper_person_ids", [personId])
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new AppFuelError("not_depot_keeper", "คุณไม่ได้เป็นผู้ดูแลคลังนี้", 403);
  return { id: data.id as string, name: data.name as string, fuelTypeId: data.fuel_type_id as string, isActive: data.is_active as boolean };
}
