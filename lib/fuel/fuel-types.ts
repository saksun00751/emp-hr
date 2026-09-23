import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireAnyFuelRead, requireFuel } from "./access";

export interface FuelType {
  id: string;
  name: string;
  isActive: boolean;
}

export async function listFuelTypes(
  supabase: SupabaseClient,
  options: { includeInactive?: boolean } = {}
): Promise<FuelType[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase.from("fuel_types").select("id, name, is_active").order("name");
  if (!options.includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: row.id, name: row.name, isActive: row.is_active }));
}

export async function saveFuelType(
  supabase: SupabaseClient,
  input: { id?: string | null; name: string; isActive: boolean }
): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อชนิดน้ำมัน");
  return callFuelRpc<string>("fuel_save_type", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_name: name,
    p_is_active: input.isActive,
  });
}

export async function deleteFuelType(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_type", { p_actor: actor, p_id: id });
}
