import { callFuelRpc, serviceRole } from "./access";
import { AppFuelError } from "./app-errors";
import { listAppDepots, type AppDepot } from "./app-issues";
import { assertKeeper, inactiveDepot } from "./app-keepers";
import { assertOwnFuelPhoto, isOwnFuelPhotoPath, signFuelAppPhotos } from "./app-photos";
import { bangkokMonthRange } from "./dates";

/**
 * Employee App fuel transfers (docs/superpowers/specs/2026-09-25-fuel-transfers-design.md,
 * destination rule changed by 2026-09-25-fuel-depot-keepers-design.md, ADR-0013).
 * A keeper is an employee an admin assigned to a depot. The keeper moves fuel
 * INTO a depot they keep; the destination comes from the body but must be one
 * of the caller's depots.
 */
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
  toDepotId: string;
  litres: number;
  /** Both or neither; when both are set they must agree with `litres`. */
  meterBefore: number | null;
  meterAfter: number | null;
  photoPaths: string[];
  note: string | null;
  clientRequestId: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_METER = 9_999_999_999;
const MAX_LITRES = 9_999_999.99;
const MAX_PHOTOS = 3;

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------
/**
 * Active depots of the destination's fuel type, excluding the destination.
 * Throws 403 `not_depot_keeper` unless the caller keeps `depotId`.
 */
export async function listTransferSources(personId: string, depotId: string): Promise<AppDepot[]> {
  const kept = await assertKeeper(personId, depotId);
  if (!kept.isActive) throw inactiveDepot(kept.name);
  return listAppDepots({ fuelTypeId: kept.fuelTypeId, excludeId: kept.id });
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

/** Validates a snake_case request body (the 400 rules). */
export function parseCreateAppTransferBody(body: unknown): CreateAppTransferInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("รูปแบบข้อมูลไม่ถูกต้อง");
  const b = body as Record<string, unknown>;

  for (const key of ["from_depot_id", "to_depot_id", "client_request_id"] as const) {
    if (typeof b[key] !== "string" || !UUID_RE.test(b[key])) invalid(`${key} ไม่ถูกต้อง`);
  }
  if (!isFiniteNumber(b.litres) || b.litres > MAX_LITRES) invalid("litres ไม่ถูกต้อง");
  const meters = (["meter_before", "meter_after"] as const).map((key) => {
    const value = b[key];
    if (value === undefined || value === null) return null;
    if (!isFiniteNumber(value) || value < 0 || value > MAX_METER) invalid(`${key} ไม่ถูกต้อง`);
    return value;
  });
  if ((meters[0] === null) !== (meters[1] === null)) invalid("ต้องส่ง meter_before และ meter_after พร้อมกัน หรือไม่ส่งเลย");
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
    toDepotId: (b.to_depot_id as string).toLowerCase(),
    litres: b.litres,
    meterBefore: meters[0],
    meterAfter: meters[1],
    photoPaths: b.photo_paths as string[],
    note,
    clientRequestId: (b.client_request_id as string).toLowerCase(),
  };
}

/**
 * Records a Fuel Transfer into a depot the caller keeps.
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

  const destination = await assertKeeper(personId, input.toDepotId);

  const litres = round2(input.litres);
  if (!(litres > 0)) throw new AppFuelError("litres_not_positive", "จำนวนลิตรต้องมากกว่า 0");
  let meterBefore: number | null = null;
  let meterAfter: number | null = null;
  if (input.meterBefore !== null && input.meterAfter !== null) {
    meterBefore = round2(input.meterBefore);
    meterAfter = round2(input.meterAfter);
    if (!(meterAfter > meterBefore)) {
      throw new AppFuelError("meter_not_increasing", "มิเตอร์หลังต้องมากกว่ามิเตอร์ก่อนย้าย");
    }
    if (Math.round(meterAfter * 100 - meterBefore * 100) / 100 !== litres) {
      throw new AppFuelError("litres_mismatch", "จำนวนลิตรไม่ตรงกับผลต่างของมิเตอร์");
    }
  }

  const paths = [...new Set(input.photoPaths)];
  if (paths.length === 0) throw new AppFuelError("photo_required", "กรุณาแนบรูปหลักฐานอย่างน้อย 1 รูป");
  if (paths.length > MAX_PHOTOS) {
    throw new AppFuelError("too_many_photos", `แนบรูปได้ไม่เกิน ${MAX_PHOTOS} รูป`);
  }
  if (!paths.every((p) => isOwnFuelPhotoPath(personId, p))) {
    throw new AppFuelError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  }
  for (const path of paths) await assertOwnFuelPhoto(personId, path);

  if (input.fromDepotId === destination.id) {
    throw new AppFuelError("same_depot", "คลังต้นทางต้องไม่ใช่คลังปลายทาง");
  }

  const id = await callFuelRpc<string>("fuel_save_transfer", {
    p_actor: null,
    p_id: null,
    p_from: input.fromDepotId,
    p_to: destination.id,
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
