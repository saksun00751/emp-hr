import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

/**
 * Fuel transfers between two depots of the same fuel type (ADR-0012).
 * Everything here is gated by `fuel_stock`; the app-recorded ones come from
 * lib/fuel/app-transfers.ts.
 */
export interface FuelTransfer {
  id: string;
  fromDepotId: string;
  toDepotId: string;
  transferredAt: string;
  litres: number;
  photoPath: string | null;
  /** Photos 2 and 3 (Employee App only). Read-only here. */
  extraPhotoPaths: string[];
  meterBefore: number | null;
  meterAfter: number | null;
  recordedVia: "admin" | "app";
  note: string | null;
}

export interface SaveTransferInput {
  id?: string | null;
  fromDepotId: string;
  toDepotId: string;
  /** ISO timestamp */
  transferredAt: string;
  litres: number;
  photoPath: string | null;
  note: string | null;
}

const COLUMNS =
  "id, from_depot_id, to_depot_id, transferred_at, litres, photo_path, extra_photo_paths, meter_before, meter_after, recorded_via, note";

interface TransferRow {
  id: string;
  from_depot_id: string;
  to_depot_id: string;
  transferred_at: string;
  litres: number;
  photo_path: string | null;
  extra_photo_paths: string[] | null;
  meter_before: number | null;
  meter_after: number | null;
  recorded_via: "admin" | "app";
  note: string | null;
}

function toTransfer(row: TransferRow): FuelTransfer {
  return {
    id: row.id,
    fromDepotId: row.from_depot_id,
    toDepotId: row.to_depot_id,
    transferredAt: row.transferred_at,
    litres: Number(row.litres),
    photoPath: row.photo_path,
    extraPhotoPaths: row.extra_photo_paths ?? [],
    meterBefore: row.meter_before === null ? null : Number(row.meter_before),
    meterAfter: row.meter_after === null ? null : Number(row.meter_after),
    recordedVia: row.recorded_via,
    note: row.note,
  };
}

/** Requires `fuel_stock:read`. */
export async function getTransfer(supabase: SupabaseClient, id: string): Promise<FuelTransfer | null> {
  await requireFuel(supabase, "fuel_stock", "read");
  const { data, error } = await supabase.from("fuel_transfers").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toTransfer(data as TransferRow) : null;
}

/** Requires `fuel_stock:create` (new) or `fuel_stock:update` (edit). Returns the transfer id. */
export async function saveTransfer(supabase: SupabaseClient, input: SaveTransferInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  if (!input.fromDepotId) throw new Error("กรุณาเลือกคลังต้นทาง");
  if (!input.toDepotId) throw new Error("กรุณาเลือกคลังปลายทาง");
  if (input.fromDepotId === input.toDepotId) throw new Error("คลังต้นทางและปลายทางต้องเป็นคนละคลัง");
  if (!input.transferredAt || Number.isNaN(Date.parse(input.transferredAt))) {
    throw new Error("กรุณาระบุวันเวลาที่ย้าย");
  }
  if (!Number.isFinite(input.litres) || input.litres <= 0) throw new Error("จำนวนลิตรต้องมากกว่า 0");

  return callFuelRpc<string>("fuel_save_transfer", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_from: input.fromDepotId,
    p_to: input.toDepotId,
    p_at: input.transferredAt,
    p_litres: input.litres,
    p_meter_before: null,
    p_meter_after: null,
    p_photo_path: input.photoPath,
    p_extra_photo_paths: [],
    p_note: input.note,
    p_via: "admin",
    p_person_actor: null,
    p_client_request_id: null,
  });
}

/** Requires `fuel_stock:delete`. Rejected when removing it would break a depot's range. */
export async function deleteTransfer(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_transfer", { p_actor: actor, p_id: id });
}
