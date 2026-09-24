import { callFuelRpc, serviceRole } from "./access";
import { AppFuelError } from "./app-errors";
import { listAppDepots, type AppDepot } from "./app-issues";
import { assertOwnFuelPhoto, isOwnFuelPhotoPath, signFuelAppPhotos } from "./app-photos";
import { bangkokMonthRange } from "./dates";

/**
 * Employee App fuel transfers (docs/superpowers/specs/2026-09-25-fuel-transfers-design.md).
 * A keeper is an employee who holds (Vehicle Assignment) an active vehicle
 * that backs an active depot: its cargo tank. The keeper moves fuel INTO that
 * depot; the destination always comes from the token's person, never the body.
 */
export interface AppKeeperContext {
  vehicle: { id: string; licensePlate: string; label: string };
  depot: AppDepot;
}

export interface AppTransferRecord {
  id: string;
  transferredAt: string;
  fromDepotId: string;
  fromDepotName: string;
  toDepotId: string;
  toDepotName: string;
  fuelTypeName: string;
  litres: number;
  meterBefore: number | null;
  meterAfter: number | null;
  photoUrls: string[];
  note: string | null;
}

export interface CreateAppTransferInput {
  fromDepotId: string;
  meterBefore: number;
  meterAfter: number;
  photoPaths: string[];
  note: string | null;
  clientRequestId: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_METER = 9_999_999_999;
const MAX_PHOTOS = 3;

// ---------------------------------------------------------------------------
// Keeper context and sources
// ---------------------------------------------------------------------------
interface KeeperInternal extends AppKeeperContext {
  fuelTypeId: string;
}

async function readKeeper(personId: string): Promise<KeeperInternal | null> {
  const admin = serviceRole();
  const { data: vehicles, error } = await admin
    .from("vehicles")
    .select("id, license_plate, brand, model")
    .eq("assigned_employee_id", personId)
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  if (!vehicles?.length) return null;

  const { data: depots, error: depotError } = await admin
    .from("fuel_depots")
    .select("id, vehicle_id, fuel_type_id")
    .in("vehicle_id", vehicles.map((v) => v.id as string))
    .eq("is_active", true)
    .order("name")
    .limit(1);
  if (depotError) throw new Error(depotError.message);
  const linked = depots?.[0];
  if (!linked) return null;

  const vehicle = vehicles.find((v) => v.id === linked.vehicle_id)!;
  const depot = (await listAppDepots({ fuelTypeId: linked.fuel_type_id })).find((d) => d.id === linked.id);
  if (!depot) return null;
  return {
    fuelTypeId: linked.fuel_type_id as string,
    vehicle: {
      id: vehicle.id as string,
      licensePlate: vehicle.license_plate as string,
      label: `${vehicle.license_plate} · ${vehicle.brand} ${vehicle.model}`,
    },
    depot,
  };
}

function notKeeper(): never {
  throw new AppFuelError("not_depot_keeper", "คุณไม่ได้ถือรถที่เป็นคลังน้ำมัน", 403);
}

/** The vehicle the caller holds that backs a depot, and that depot; null when the caller is not a keeper. */
export async function getKeeperContext(personId: string): Promise<AppKeeperContext | null> {
  const keeper = await readKeeper(personId);
  if (!keeper) return null;
  return { vehicle: keeper.vehicle, depot: keeper.depot };
}

/** Active depots of the keeper's fuel type, excluding the keeper's own. Throws 403 `not_depot_keeper`. */
export async function listTransferSources(personId: string): Promise<AppDepot[]> {
  const keeper = (await readKeeper(personId)) ?? notKeeper();
  return listAppDepots({ fuelTypeId: keeper.fuelTypeId, excludeId: keeper.depot.id });
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
interface TransferRow {
  id: string;
  from_depot_id: string;
  to_depot_id: string;
  transferred_at: string;
  litres: number;
  meter_before: number | null;
  meter_after: number | null;
  photo_path: string | null;
  extra_photo_paths: string[] | null;
  note: string | null;
  created_by_person: string | null;
  from_depot: { name: string; fuel_types: { name: string } | null } | null;
  to_depot: { name: string } | null;
}

const TRANSFER_SELECT =
  "id, from_depot_id, to_depot_id, transferred_at, litres, meter_before, meter_after, photo_path, extra_photo_paths, note, created_by_person, " +
  "from_depot:fuel_depots!from_depot_id(name, fuel_types(name)), to_depot:fuel_depots!to_depot_id(name)";

const num = (value: number | null) => (value === null ? null : Number(value));

async function toRecords(rows: TransferRow[]): Promise<AppTransferRecord[]> {
  const pathsOf = (r: TransferRow) => [r.photo_path, ...(r.extra_photo_paths ?? [])].filter((p): p is string => !!p);
  const urls = await signFuelAppPhotos(rows.flatMap(pathsOf));
  return rows.map((r) => ({
    id: r.id,
    transferredAt: new Date(r.transferred_at).toISOString(),
    fromDepotId: r.from_depot_id,
    fromDepotName: r.from_depot?.name ?? "",
    toDepotId: r.to_depot_id,
    toDepotName: r.to_depot?.name ?? "",
    fuelTypeName: r.from_depot?.fuel_types?.name ?? "",
    litres: Number(r.litres),
    meterBefore: num(r.meter_before),
    meterAfter: num(r.meter_after),
    photoUrls: pathsOf(r).flatMap((p) => (urls.has(p) ? [urls.get(p)!] : [])),
    note: r.note,
  }));
}

async function readTransferRow(column: "id" | "client_request_id", value: string): Promise<TransferRow | null> {
  const { data, error } = await serviceRole().from("fuel_transfers").select(TRANSFER_SELECT).eq(column, value).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as TransferRow | null) ?? null;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------
const round2 = (value: number) => Math.round(value * 100) / 100;

function invalid(message: string): never {
  throw new AppFuelError("invalid_request", message, 400);
}

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Validates a snake_case request body (the 400 rules). Any `to_depot_id` in the body is ignored. */
export function parseCreateAppTransferBody(body: unknown): CreateAppTransferInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("รูปแบบข้อมูลไม่ถูกต้อง");
  const b = body as Record<string, unknown>;

  for (const key of ["from_depot_id", "client_request_id"] as const) {
    if (typeof b[key] !== "string" || !UUID_RE.test(b[key])) invalid(`${key} ไม่ถูกต้อง`);
  }
  for (const key of ["meter_before", "meter_after"] as const) {
    const value = b[key];
    if (!isFiniteNumber(value) || value < 0 || value > MAX_METER) invalid(`${key} ไม่ถูกต้อง`);
  }
  if (!Array.isArray(b.photo_paths) || b.photo_paths.some((p) => typeof p !== "string")) {
    invalid("photo_paths ไม่ถูกต้อง");
  }
  let note: string | null = null;
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string" || b.note.length > 500) invalid("หมายเหตุต้องไม่เกิน 500 ตัวอักษร");
    note = b.note.trim() || null;
  }

  return {
    fromDepotId: (b.from_depot_id as string).toLowerCase(),
    meterBefore: b.meter_before as number,
    meterAfter: b.meter_after as number,
    photoPaths: b.photo_paths as string[],
    note,
    clientRequestId: (b.client_request_id as string).toLowerCase(),
  };
}

/**
 * Records a Fuel Transfer into the depot of the vehicle the caller holds.
 * Returns `created: false` when `clientRequestId` was already used (idempotent
 * retry): the original record comes back and nothing moves again.
 */
export async function createAppTransfer(
  personId: string,
  input: CreateAppTransferInput
): Promise<{ record: AppTransferRecord; created: boolean }> {
  const conflict = () => new AppFuelError("duplicate_request", "รหัสคำขอนี้ถูกใช้กับรายการอื่นแล้ว", 422);

  // A retry must not be re-judged against the current stock or keeper status.
  const existing = await readTransferRow("client_request_id", input.clientRequestId);
  if (existing) {
    if (existing.created_by_person !== personId) throw conflict();
    return { record: (await toRecords([existing]))[0], created: false };
  }

  const keeper = (await readKeeper(personId)) ?? notKeeper();

  const meterBefore = round2(input.meterBefore);
  const meterAfter = round2(input.meterAfter);
  if (!(meterAfter > meterBefore)) {
    throw new AppFuelError("meter_not_increasing", "มิเตอร์หลังต้องมากกว่ามิเตอร์ก่อนย้าย");
  }
  const litres = Math.round(meterAfter * 100 - meterBefore * 100) / 100;

  const paths = [...new Set(input.photoPaths)];
  if (paths.length === 0) throw new AppFuelError("photo_required", "กรุณาแนบรูปหลักฐานอย่างน้อย 1 รูป");
  if (paths.length > MAX_PHOTOS) {
    throw new AppFuelError("too_many_photos", `แนบรูปได้ไม่เกิน ${MAX_PHOTOS} รูป`);
  }
  if (!paths.every((p) => isOwnFuelPhotoPath(personId, p))) {
    throw new AppFuelError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  }
  for (const path of paths) await assertOwnFuelPhoto(personId, path);

  if (input.fromDepotId === keeper.depot.id) {
    throw new AppFuelError("same_depot", "คลังต้นทางต้องไม่ใช่คลังของรถคุณ");
  }

  const id = await callFuelRpc<string>("fuel_save_transfer", {
    p_actor: null,
    p_id: null,
    p_from: input.fromDepotId,
    p_to: keeper.depot.id,
    p_at: new Date().toISOString(),
    p_litres: litres,
    p_meter_before: meterBefore,
    p_meter_after: meterAfter,
    p_photo_path: paths[0],
    p_extra_photo_paths: paths.slice(1),
    p_note: input.note,
    p_via: "app",
    p_person_actor: personId,
    p_client_request_id: input.clientRequestId,
  });

  const row = await readTransferRow("id", id);
  if (!row) throw new Error("บันทึกแล้วแต่ไม่พบรายการ");
  if (row.created_by_person !== personId) throw conflict();
  return { record: (await toRecords([row]))[0], created: true };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
/** Transfers the caller recorded in `month` (`YYYY-MM`, Bangkok), newest first. */
export async function listAppTransfers(
  personId: string,
  month: string
): Promise<{ month: string; summary: { totalLitres: number; count: number }; items: AppTransferRecord[] }> {
  const { fromIso, toIso } = bangkokMonthRange(month);
  const { data, error } = await serviceRole()
    .from("fuel_transfers")
    .select(TRANSFER_SELECT)
    .eq("created_by_person", personId)
    .gte("transferred_at", fromIso)
    .lt("transferred_at", toIso)
    .order("transferred_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as TransferRow[];
  const totalLitres = Math.round(rows.reduce((sum, r) => sum + Number(r.litres), 0) * 100) / 100;
  return { month, summary: { totalLitres, count: rows.length }, items: await toRecords(rows) };
}
