import { callFuelRpc, serviceRole } from "./access";
import { AppFuelError } from "./app-errors";
import { assertOwnFuelPhoto, isOwnFuelPhotoPath, signFuelAppPhotos } from "./app-photos";
import { buildMonthSummary, type MonthSummary, type SummaryRow } from "./app-summary";
import { bangkokMonthRange } from "./dates";

export { buildMonthSummary } from "./app-summary";

/**
 * Employee App fuel API service layer
 * (docs/superpowers/specs/2026-09-24-fuel-employee-app-api-design.md).
 * Every function takes the caller's `personId` from the Employee App token,
 * never from a request body, and reads/writes with the service role.
 * Nothing here returns a price or an amount.
 */

export interface AppDepot {
  id: string;
  name: string;
  fuelTypeName: string;
  capacityLitres: number;
  balanceLitres: number;
  lowStockLitres: number;
  isLow: boolean;
}

export interface AppVehicle {
  id: string;
  licensePlate: string;
  label: string;
  isMine: boolean;
  lastOdometer: number | null;
  lastOdometerAt: string | null;
}

export interface AppIssueRecord {
  id: string;
  issuedAt: string;
  depotId: string;
  depotName: string;
  fuelTypeName: string;
  vehicleId: string;
  licensePlate: string;
  litres: number;
  meterBefore: number | null;
  meterAfter: number | null;
  odometer: number | null;
  photoUrls: string[];
  note: string | null;
}

export interface CreateAppIssueInput {
  depotId: string;
  vehicleId: string;
  /** Typed by the employee. Null from app builds that send the meters instead. */
  litres: number | null;
  meterBefore: number | null;
  meterAfter: number | null;
  odometer: number | null;
  photoPaths: string[];
  note: string | null;
  clientRequestId: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_METER = 9_999_999_999;
const MAX_LITRES = 9_999_999.99;
const MAX_PHOTOS = 3;

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------
/** Active depots. `fuelTypeId` / `excludeId` narrow the list (transfer sources), `keeperPersonId` keeps only that employee's depots. */
export async function listAppDepots(
  options: { fuelTypeId?: string; excludeId?: string; keeperPersonId?: string } = {}
): Promise<AppDepot[]> {
  const admin = serviceRole();
  let query = admin
    .from("fuel_depots")
    .select("id, name, capacity_litres, low_stock_litres, opening_balance_litres, fuel_types(name)")
    .eq("is_active", true)
    .order("name");
  if (options.fuelTypeId) query = query.eq("fuel_type_id", options.fuelTypeId);
  if (options.excludeId) query = query.neq("id", options.excludeId);
  if (options.keeperPersonId) query = query.contains("keeper_person_ids", [options.keeperPersonId]);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const depots = (data ?? []) as unknown as Array<{
    id: string;
    name: string;
    capacity_litres: number;
    low_stock_litres: number;
    opening_balance_litres: number;
    fuel_types: { name: string } | null;
  }>;
  if (depots.length === 0) return [];

  // Only the listed depots, chunked: an unfiltered read of the view is cut at
  // PostgREST's max-rows and would silently fall back to opening balances.
  const balanceById = new Map<string, number>();
  for (let i = 0; i < depots.length; i += 100) {
    const { data: balances, error: balanceError } = await admin
      .from("fuel_depot_balances")
      .select("depot_id, balance_litres")
      .in("depot_id", depots.slice(i, i + 100).map((d) => d.id));
    if (balanceError) throw new Error(balanceError.message);
    for (const b of balances ?? []) balanceById.set(b.depot_id as string, Number(b.balance_litres));
  }

  return depots.map((d) => {
    const balanceLitres = balanceById.get(d.id) ?? Number(d.opening_balance_litres);
    const lowStockLitres = Number(d.low_stock_litres);
    return {
      id: d.id,
      name: d.name,
      fuelTypeName: d.fuel_types?.name ?? "",
      capacityLitres: Number(d.capacity_litres),
      balanceLitres,
      lowStockLitres,
      isLow: balanceLitres <= lowStockLitres,
    };
  });
}

export async function latestOdometer(vehicleId: string): Promise<{ odometer: number; at: string } | null> {
  const { data, error } = await serviceRole()
    .from("fuel_issues")
    .select("odometer, issued_at")
    .eq("vehicle_id", vehicleId)
    .not("odometer", "is", null)
    .order("issued_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  const row = data?.[0];
  return row ? { odometer: Number(row.odometer), at: new Date(row.issued_at).toISOString() } : null;
}

export async function listAppVehicles(personId: string): Promise<AppVehicle[]> {
  const admin = serviceRole();
  const [vehicles, odometers] = await Promise.all([
    admin.from("vehicles").select("id, license_plate, brand, model, assigned_employee_id").eq("is_active", true),
    admin.rpc("fuel_last_odometers"),
  ]);
  if (vehicles.error) throw new Error(vehicles.error.message);
  if (odometers.error) throw new Error(odometers.error.message);

  const last = new Map<string, { odometer: number; at: string }>(
    ((odometers.data ?? []) as Array<{ vehicle_id: string; odometer: number; issued_at: string }>).map((row) => [
      row.vehicle_id,
      { odometer: Number(row.odometer), at: new Date(row.issued_at).toISOString() },
    ])
  );

  return (vehicles.data ?? [])
    .map((v) => ({
      id: v.id as string,
      licensePlate: v.license_plate as string,
      label: `${v.license_plate} · ${v.brand} ${v.model}`,
      isMine: v.assigned_employee_id === personId,
      lastOdometer: wholeKm(last.get(v.id)?.odometer ?? null),
      lastOdometerAt: last.get(v.id)?.at ?? null,
    }))
    .sort((a, b) => Number(b.isMine) - Number(a.isMine) || a.licensePlate.localeCompare(b.licensePlate, "th"));
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
interface IssueRow {
  id: string;
  depot_id: string;
  vehicle_id: string;
  employee_id: string;
  issued_at: string;
  litres: number;
  odometer: number | null;
  meter_before: number | null;
  meter_after: number | null;
  photo_path: string | null;
  extra_photo_paths: string[] | null;
  note: string | null;
  fuel_depots: { name: string; fuel_types: { name: string } | null } | null;
  vehicles: { license_plate: string } | null;
}

const ISSUE_SELECT =
  "id, depot_id, vehicle_id, employee_id, issued_at, litres, odometer, meter_before, meter_after, photo_path, extra_photo_paths, note, " +
  "fuel_depots(name, fuel_types(name)), vehicles(license_plate)";

const num = (value: number | null) => (value === null ? null : Number(value));

/**
 * Odometer as the Employee App sees it: whole km. `fuel_issues.odometer` is numeric(12,1) (back office can
 * record 48210.5) but the app's field is an integer, and a decimal would fail decoding of the whole payload.
 * Only for output — the "must increase" check keeps using the exact value.
 */
export const wholeKm = (value: number | null) => (value === null ? null : Math.floor(Number(value)));

async function toRecords(rows: IssueRow[]): Promise<AppIssueRecord[]> {
  const pathsOf = (r: IssueRow) => [r.photo_path, ...(r.extra_photo_paths ?? [])].filter((p): p is string => !!p);
  const urls = await signFuelAppPhotos(rows.flatMap(pathsOf));
  return rows.map((r) => ({
    id: r.id,
    issuedAt: new Date(r.issued_at).toISOString(),
    depotId: r.depot_id,
    depotName: r.fuel_depots?.name ?? "",
    fuelTypeName: r.fuel_depots?.fuel_types?.name ?? "",
    vehicleId: r.vehicle_id,
    licensePlate: r.vehicles?.license_plate ?? "",
    litres: Number(r.litres),
    meterBefore: num(r.meter_before),
    meterAfter: num(r.meter_after),
    odometer: wholeKm(r.odometer),
    photoUrls: pathsOf(r).flatMap((p) => (urls.has(p) ? [urls.get(p)!] : [])),
    note: r.note,
  }));
}

async function readIssueRow(column: "id" | "client_request_id", value: string): Promise<IssueRow | null> {
  const { data, error } = await serviceRole().from("fuel_issues").select(ISSUE_SELECT).eq(column, value).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as IssueRow | null) ?? null;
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
export function parseCreateAppIssueBody(body: unknown): CreateAppIssueInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("รูปแบบข้อมูลไม่ถูกต้อง");
  const b = body as Record<string, unknown>;

  for (const key of ["depot_id", "vehicle_id", "client_request_id"] as const) {
    if (typeof b[key] !== "string" || !UUID_RE.test(b[key])) invalid(`${key} ไม่ถูกต้อง`);
  }
  const [meterBefore, meterAfter] = (["meter_before", "meter_after"] as const).map((key) => {
    const value = b[key];
    if (value === undefined || value === null) return null;
    if (!isFiniteNumber(value) || value < 0 || value > MAX_METER) invalid(`${key} ไม่ถูกต้อง`);
    return value;
  });
  if ((meterBefore === null) !== (meterAfter === null)) {
    invalid("ต้องส่ง meter_before และ meter_after พร้อมกัน หรือไม่ส่งเลย");
  }
  let litres: number | null = null;
  if (b.litres !== undefined && b.litres !== null) {
    if (!isFiniteNumber(b.litres) || b.litres > MAX_LITRES) invalid("litres ไม่ถูกต้อง");
    litres = b.litres;
  }
  if (litres === null && meterBefore === null) invalid("litres ไม่ถูกต้อง");
  let odometer: number | null = null;
  if (b.odometer !== undefined && b.odometer !== null) {
    if (!isFiniteNumber(b.odometer) || b.odometer < 0 || b.odometer > MAX_METER) invalid("odometer ไม่ถูกต้อง");
    odometer = b.odometer;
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
    depotId: b.depot_id as string,
    vehicleId: b.vehicle_id as string,
    litres,
    meterBefore,
    meterAfter,
    odometer,
    photoPaths: b.photo_paths as string[],
    note,
    clientRequestId: (b.client_request_id as string).toLowerCase(),
  };
}

const km = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });

/**
 * Records a Fuel Issue for the calling employee. Returns `created: false`
 * when `clientRequestId` was already used (idempotent retry): the original
 * record comes back and nothing is deducted again.
 */
export async function createAppIssue(
  personId: string,
  input: CreateAppIssueInput
): Promise<{ record: AppIssueRecord; created: boolean }> {
  const conflict = () =>
    new AppFuelError("duplicate_request", "รหัสคำขอนี้ถูกใช้กับรายการอื่นแล้ว", 422);

  // A retry must not be re-judged against rules the first attempt changed
  // (its own odometer is now the latest one), so look it up first.
  const existing = await readIssueRow("client_request_id", input.clientRequestId);
  if (existing) {
    if (existing.employee_id !== personId) throw conflict();
    return { record: (await toRecords([existing]))[0], created: false };
  }

  let litres = input.litres === null ? null : round2(input.litres);
  if (litres !== null && !(litres > 0)) {
    throw new AppFuelError("litres_not_positive", "จำนวนลิตรต้องมากกว่า 0");
  }
  let meterBefore: number | null = null;
  let meterAfter: number | null = null;
  if (input.meterBefore !== null && input.meterAfter !== null) {
    meterBefore = round2(input.meterBefore);
    meterAfter = round2(input.meterAfter);
    if (!(meterAfter > meterBefore)) {
      throw new AppFuelError("meter_not_increasing", "มิเตอร์หลังต้องมากกว่ามิเตอร์ก่อนเติม");
    }
    const metered = Math.round(meterAfter * 100 - meterBefore * 100) / 100;
    if (litres !== null && litres !== metered) {
      throw new AppFuelError("litres_mismatch", "จำนวนลิตรไม่ตรงกับผลต่างของมิเตอร์");
    }
    litres = metered;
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

  const odometer = input.odometer === null ? null : Math.round(input.odometer * 10) / 10;
  if (odometer !== null) {
    const last = await latestOdometer(input.vehicleId);
    if (last && !(odometer > last.odometer)) {
      throw new AppFuelError("odometer_not_increasing", `เลขไมล์ต้องมากกว่าครั้งก่อน (${km(last.odometer)} กม.)`);
    }
  }

  const id = await callFuelRpc<string>("fuel_save_issue", {
    p_actor: null,
    p_id: null,
    p_depot_id: input.depotId,
    p_vehicle_id: input.vehicleId,
    p_employee_id: personId,
    p_issued_at: new Date().toISOString(),
    p_litres: litres,
    p_odometer: odometer,
    p_photo_path: paths[0],
    p_note: input.note,
    p_meter_before: meterBefore,
    p_meter_after: meterAfter,
    p_extra_photo_paths: paths.slice(1),
    p_via: "app",
    p_person_actor: personId,
    p_client_request_id: input.clientRequestId,
  });

  const row = await readIssueRow("id", id);
  if (!row) throw new Error("บันทึกแล้วแต่ไม่พบรายการ");
  if (row.employee_id !== personId) throw conflict();
  return { record: (await toRecords([row]))[0], created: true };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
/** Current Bangkok month as `YYYY-MM`. */
export function currentBangkokMonth(now = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export async function listAppHistory(
  personId: string,
  month: string
): Promise<{ month: string; summary: MonthSummary; items: AppIssueRecord[] }> {
  const { fromIso, toIso } = bangkokMonthRange(month);
  const admin = serviceRole();

  const { data, error } = await admin
    .from("fuel_issues")
    .select(ISSUE_SELECT)
    .eq("employee_id", personId)
    .gte("issued_at", fromIso)
    .lt("issued_at", toIso)
    .order("issued_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as IssueRow[];

  // "Previous odometer" is the latest one on the same vehicle before each
  // issue, from any employee: rows of these vehicles in the month, plus the
  // latest one before the month started.
  const withOdometer = rows.filter((r) => r.odometer !== null);
  const vehicleIds = [...new Set(withOdometer.map((r) => r.vehicle_id))];
  const previousById = new Map<string, number | null>();

  await Promise.all(
    vehicleIds.map(async (vehicleId) => {
      const [inMonth, before] = await Promise.all([
        admin
          .from("fuel_issues")
          .select("id, odometer")
          .eq("vehicle_id", vehicleId)
          .not("odometer", "is", null)
          .gte("issued_at", fromIso)
          .lt("issued_at", toIso)
          .order("issued_at", { ascending: true })
          .order("created_at", { ascending: true }),
        admin
          .from("fuel_issues")
          .select("odometer")
          .eq("vehicle_id", vehicleId)
          .not("odometer", "is", null)
          .lt("issued_at", fromIso)
          .order("issued_at", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
      if (inMonth.error) throw new Error(inMonth.error.message);
      if (before.error) throw new Error(before.error.message);
      let previous: number | null = before.data?.[0] ? Number(before.data[0].odometer) : null;
      for (const r of inMonth.data ?? []) {
        previousById.set(r.id as string, previous);
        previous = Number(r.odometer);
      }
    })
  );

  const summaryRows: SummaryRow[] = rows.map((r) => ({
    id: r.id,
    issuedAt: r.issued_at,
    depotId: r.depot_id,
    depotName: r.fuel_depots?.name ?? "",
    litres: Number(r.litres),
    odometer: num(r.odometer),
    previousOdometer: previousById.get(r.id) ?? null,
  }));

  return { month, summary: buildMonthSummary(month, summaryRows), items: await toRecords(rows) };
}
