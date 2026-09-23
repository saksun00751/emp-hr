import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface SaveIssueInput {
  id?: string | null;
  depotId: string;
  vehicleId: string;
  employeeId: string;
  issuedAt: string;
  litres: number;
  odometer: number | null;
  photoPath: string | null;
  note: string | null;
}

export async function saveIssue(supabase: SupabaseClient, input: SaveIssueInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_records", input.id ? "update" : "create");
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
