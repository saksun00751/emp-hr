import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireAnyFuelRead, requireFuel, serviceRole } from "./access";

export interface FuelDepot {
  id: string;
  name: string;
  fuelTypeId: string;
  fuelTypeName: string;
  capacityLitres: number;
  lowStockLitres: number;
  openingBalanceLitres: number;
  isActive: boolean;
  receivedLitres: number;
  issuedLitres: number;
  transferredInLitres: number;
  transferredOutLitres: number;
  balanceLitres: number;
  /** balance <= low-stock threshold */
  isLow: boolean;
  /** Vehicle whose cargo tank this depot is (ADR-0012); null for a plain depot. */
  vehicleId: string | null;
  /** "plate · brand model" of the linked vehicle; null when unlinked. */
  vehicleLabel: string | null;
}

export interface SaveDepotInput {
  id?: string | null;
  name: string;
  fuelTypeId: string;
  capacityLitres: number;
  lowStockLitres: number;
  openingBalanceLitres: number;
  isActive: boolean;
  /** Link the depot to an active vehicle (one depot per vehicle). null unlinks. */
  vehicleId?: string | null;
}

export interface LedgerRow {
  kind: "receipt" | "issue" | "transfer_in" | "transfer_out";
  id: string;
  depotId: string;
  depotName: string;
  occurredAt: string;
  deltaLitres: number;
  runningBalance: number;
  label: string;
  hasFile: boolean;
  recordedBy: string | null;
  /** Receipts: 0 or 1. Issues and transfers: photo 1 plus extra photos. For transfers `label` is the other depot. */
  fileCount: number;
  /** Issues recorded through the Employee App; null otherwise. */
  meterBefore: number | null;
  meterAfter: number | null;
  recordedVia: "admin" | "app";
}

const DEPOT_COLUMNS =
  "id, name, fuel_type_id, capacity_litres, low_stock_litres, opening_balance_litres, is_active, vehicle_id, fuel_types(name)";

interface DepotRow {
  id: string;
  name: string;
  fuel_type_id: string;
  capacity_litres: number;
  low_stock_litres: number;
  opening_balance_litres: number;
  is_active: boolean;
  vehicle_id: string | null;
  fuel_types: { name: string } | null;
}

interface BalanceRow {
  depot_id: string;
  received_litres: number;
  issued_litres: number;
  transferred_in_litres: number;
  transferred_out_litres: number;
  balance_litres: number;
}

/** Chunked so a long depot list never exceeds PostgREST's URL length limit. */
const BALANCE_CHUNK = 100;

async function readBalances(ids: string[]): Promise<Map<string, BalanceRow>> {
  const balances = new Map<string, BalanceRow>();
  for (let i = 0; i < ids.length; i += BALANCE_CHUNK) {
    const { data, error } = await serviceRole()
      .from("fuel_depot_balances")
      .select("depot_id, received_litres, issued_litres, transferred_in_litres, transferred_out_litres, balance_litres")
      .in("depot_id", ids.slice(i, i + BALANCE_CHUNK));
    if (error) throw new Error(error.message);
    for (const row of data as BalanceRow[]) balances.set(row.depot_id, row);
  }
  return balances;
}

/**
 * Labels for linked vehicles. Read with the service role: a stock reader is
 * not guaranteed `vehicles:read`, and the caller was already gated.
 */
async function readVehicleLabels(rows: DepotRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((row) => row.vehicle_id).filter((id): id is string => !!id))];
  const labels = new Map<string, string>();
  for (let i = 0; i < ids.length; i += BALANCE_CHUNK) {
    const { data, error } = await serviceRole()
      .from("vehicles")
      .select("id, license_plate, brand, model")
      .in("id", ids.slice(i, i + BALANCE_CHUNK));
    if (error) throw new Error(error.message);
    for (const v of data ?? []) labels.set(v.id, `${v.license_plate} · ${v.brand} ${v.model}`);
  }
  return labels;
}

function toDepot(row: DepotRow, balance: BalanceRow | undefined, vehicleLabels: Map<string, string>): FuelDepot {
  const balanceLitres = Number(balance?.balance_litres ?? row.opening_balance_litres);
  const lowStockLitres = Number(row.low_stock_litres);
  return {
    id: row.id,
    name: row.name,
    fuelTypeId: row.fuel_type_id,
    fuelTypeName: row.fuel_types?.name ?? "",
    capacityLitres: Number(row.capacity_litres),
    lowStockLitres,
    openingBalanceLitres: Number(row.opening_balance_litres),
    isActive: row.is_active,
    receivedLitres: Number(balance?.received_litres ?? 0),
    issuedLitres: Number(balance?.issued_litres ?? 0),
    transferredInLitres: Number(balance?.transferred_in_litres ?? 0),
    transferredOutLitres: Number(balance?.transferred_out_litres ?? 0),
    balanceLitres,
    isLow: balanceLitres <= lowStockLitres,
    vehicleId: row.vehicle_id,
    vehicleLabel: row.vehicle_id ? (vehicleLabels.get(row.vehicle_id) ?? null) : null,
  };
}

/** Requires `fuel_stock:read` or `fuel_records:read`. Active depots unless includeInactive. */
export async function listDepots(
  supabase: SupabaseClient,
  options: { includeInactive?: boolean } = {}
): Promise<FuelDepot[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase.from("fuel_depots").select(DEPOT_COLUMNS).order("name");
  if (!options.includeInactive) query = query.eq("is_active", true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as DepotRow[];
  const [balances, vehicleLabels] = await Promise.all([readBalances(rows.map((row) => row.id)), readVehicleLabels(rows)]);
  return rows.map((row) => toDepot(row, balances.get(row.id), vehicleLabels));
}

export async function getDepot(supabase: SupabaseClient, id: string): Promise<FuelDepot | null> {
  await requireAnyFuelRead(supabase);
  const { data, error } = await supabase.from("fuel_depots").select(DEPOT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as DepotRow;
  const [balances, vehicleLabels] = await Promise.all([readBalances([row.id]), readVehicleLabels([row])]);
  return toDepot(row, balances.get(row.id), vehicleLabels);
}

function requireNumber(value: number, message: string) {
  if (!Number.isFinite(value)) throw new Error(message);
  return value;
}

export async function saveDepot(supabase: SupabaseClient, input: SaveDepotInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อคลัง");
  if (!input.fuelTypeId) throw new Error("กรุณาเลือกชนิดน้ำมัน");
  const capacity = requireNumber(input.capacityLitres, "กรุณากรอกความจุ");
  if (capacity <= 0) throw new Error("ความจุต้องมากกว่า 0");
  const lowStock = requireNumber(input.lowStockLitres, "กรุณากรอกจุดเตือน");
  const opening = requireNumber(input.openingBalanceLitres, "กรุณากรอกยอดยกมา");
  if (lowStock < 0 || opening < 0) throw new Error("ตัวเลขต้องไม่ติดลบ");

  return callFuelRpc<string>("fuel_save_depot", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_name: name,
    p_fuel_type_id: input.fuelTypeId,
    p_capacity: capacity,
    p_low_stock: lowStock,
    p_opening: opening,
    p_is_active: input.isActive,
    p_vehicle_id: input.vehicleId ?? null,
  });
}

export async function setDepotActive(supabase: SupabaseClient, id: string, isActive: boolean): Promise<void> {
  const depot = await getDepot(supabase, id);
  if (!depot) throw new Error("ไม่พบคลังนี้");
  await saveDepot(supabase, { ...depot, id, isActive });
}

export async function deleteDepot(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_depot", { p_actor: actor, p_id: id });
}

interface LedgerDbRow {
  kind: LedgerRow["kind"];
  id: string;
  depot_id: string;
  depot_name: string;
  occurred_at: string;
  delta_litres: number;
  running_balance: number;
  label: string | null;
  has_file: boolean;
  recorded_by: string | null;
  file_count: number;
  meter_before: number | null;
  meter_after: number | null;
  recorded_via: "admin" | "app";
}

/**
 * Receipts, issues and transfers (both legs) with a per-depot running balance. Requires
 * `fuel_stock:read`: the ledger is a stock view, so it shows issue litres
 * and vehicle plates to stock readers too.
 */
export async function listLedger(
  supabase: SupabaseClient,
  options: { depotId?: string | null; fromIso: string; toIso: string; limit?: number }
): Promise<LedgerRow[]> {
  await requireFuel(supabase, "fuel_stock", "read");
  const rows = await callFuelRpc<LedgerDbRow[]>("fuel_ledger", {
    p_depot_id: options.depotId ?? null,
    p_from: options.fromIso,
    p_to: options.toIso,
    p_limit: options.limit ?? 5000,
  });
  return (rows ?? []).map((row) => ({
    kind: row.kind,
    id: row.id,
    depotId: row.depot_id,
    depotName: row.depot_name,
    occurredAt: row.occurred_at,
    deltaLitres: Number(row.delta_litres),
    runningBalance: Number(row.running_balance),
    label: row.label ?? "",
    hasFile: row.has_file,
    recordedBy: row.recorded_by,
    fileCount: Number(row.file_count),
    meterBefore: row.meter_before === null ? null : Number(row.meter_before),
    meterAfter: row.meter_after === null ? null : Number(row.meter_after),
    recordedVia: row.recorded_via,
  }));
}

export interface LinkableVehicle {
  id: string;
  label: string;
}

/**
 * Vehicles a depot may be linked to (ADR-0012): active vehicles not linked to
 * another depot, plus the one the given depot is linked to now. Read with the
 * service role after the `fuel_stock:read` gate (a depot editor is not
 * guaranteed `vehicles:read`).
 */
export async function listLinkableVehicles(
  supabase: SupabaseClient,
  currentDepotId?: string | null
): Promise<LinkableVehicle[]> {
  await requireFuel(supabase, "fuel_stock", "read");
  const admin = serviceRole();
  const [vehicles, linked] = await Promise.all([
    admin.from("vehicles").select("id, license_plate, brand, model, is_active").order("license_plate"),
    admin.from("fuel_depots").select("id, vehicle_id").not("vehicle_id", "is", null),
  ]);
  if (vehicles.error) throw new Error(vehicles.error.message);
  if (linked.error) throw new Error(linked.error.message);

  const takenByOthers = new Set(
    (linked.data ?? []).filter((d) => d.id !== currentDepotId).map((d) => d.vehicle_id as string)
  );
  const current = new Set(
    (linked.data ?? []).filter((d) => d.id === currentDepotId).map((d) => d.vehicle_id as string)
  );
  return (vehicles.data ?? [])
    .filter((v) => !takenByOthers.has(v.id) && (v.is_active || current.has(v.id)))
    .map((v) => ({ id: v.id, label: `${v.license_plate} · ${v.brand} ${v.model}` }));
}
