import type { SupabaseClient } from "@supabase/supabase-js";
import { listDepots } from "@/lib/fuel/depots";
import { listIssueFormOptions, type EmployeeOption, type VehicleOption } from "@/lib/fuel/issues";

export interface DepotOption {
  id: string;
  name: string;
  fuelTypeId: string;
  fuelTypeName: string;
  balanceLitres: number;
  capacityLitres: number;
}

export interface FuelFormOptions {
  depots: DepotOption[];
  vehicles: VehicleOption[];
  employees: EmployeeOption[];
}

/** Best-effort: each list degrades to empty when the caller lacks its permission. */
export async function loadFuelFormOptions(supabase: SupabaseClient): Promise<FuelFormOptions> {
  const [depots, issueOptions] = await Promise.all([
    listDepots(supabase).catch(() => []),
    listIssueFormOptions(supabase).catch(() => ({ vehicles: [], employees: [] })),
  ]);
  return {
    depots: depots.map((d) => ({
      id: d.id,
      name: d.name,
      fuelTypeId: d.fuelTypeId,
      fuelTypeName: d.fuelTypeName,
      balanceLitres: d.balanceLitres,
      capacityLitres: d.capacityLitres,
    })),
    ...issueOptions,
  };
}
