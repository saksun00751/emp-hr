import { callFuelRpc, serviceRole } from "./access";
import { AppFuelError } from "./app-errors";
import { assertKeeper } from "./app-keepers";
import { assertOwnFuelPhoto, isOwnFuelPhotoPath, signFuelAppPhotos } from "./app-photos";
import { bangkokMonthRange } from "./dates";

/**
 * Employee App receipts: a keeper receives fuel from a supplier into a depot
 * they keep (docs/superpowers/specs/2026-09-25-fuel-depot-keepers-design.md).
 * Unlike issues and transfers, receipts carry prices.
 */
export interface AppReceiptRecord {
  id: string;
  receivedAt: string;
  depotId: string;
  depotName: string;
  fuelTypeName: string;
  litres: number;
  unitPrice: number;
  totalAmount: number;
  supplierName: string | null;
  documentNo: string | null;
  photoUrls: string[];
  note: string | null;
}

export interface CreateAppReceiptInput {
  depotId: string;
  litres: number;
  unitPrice: number;
  supplierName: string | null;
  documentNo: string | null;
  photoPaths: string[];
  note: string | null;
  clientRequestId: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LITRES = 9_999_999.99;
const MAX_UNIT_PRICE = 99_999.9999;
const MAX_PHOTOS = 3;

const invalid400 = (message: string): never => {
  throw new AppFuelError("invalid_request", message, 400);
};
const invalid422 = (message: string): never => {
  throw new AppFuelError("invalid_request", message, 422);
};

/**
 * Structural checks only (types, uuids): the 400 rules. Value ranges are
 * judged in `createAppReceipt`, after the keeper check, in the spec's order.
 */
export function parseCreateAppReceiptBody(body: unknown): CreateAppReceiptInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid400("รูปแบบข้อมูลไม่ถูกต้อง");
  const b = body as Record<string, unknown>;

  for (const key of ["depot_id", "client_request_id"] as const) {
    if (typeof b[key] !== "string" || !UUID_RE.test(b[key])) invalid400(`${key} ไม่ถูกต้อง`);
  }
  for (const key of ["litres", "unit_price"] as const) {
    if (typeof b[key] !== "number") invalid400(`${key} ไม่ถูกต้อง`);
  }
  for (const key of ["supplier_name", "document_no", "note"] as const) {
    if (b[key] !== undefined && b[key] !== null && typeof b[key] !== "string") invalid400(`${key} ไม่ถูกต้อง`);
  }
  if (!Array.isArray(b.photo_paths) || b.photo_paths.some((p) => typeof p !== "string")) invalid400("photo_paths ไม่ถูกต้อง");

  return {
    depotId: (b.depot_id as string).toLowerCase(),
    litres: b.litres as number,
    unitPrice: b.unit_price as number,
    supplierName: (b.supplier_name as string | null | undefined) ?? null,
    documentNo: (b.document_no as string | null | undefined) ?? null,
    photoPaths: b.photo_paths as string[],
    note: (b.note as string | null | undefined) ?? null,
    clientRequestId: (b.client_request_id as string).toLowerCase(),
  };
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
interface ReceiptRow {
  id: string;
  depot_id: string;
  received_at: string;
  litres: number;
  unit_price: number;
  total_amount: number;
  supplier_name: string | null;
  document_no: string | null;
  attachment_path: string | null;
  extra_attachment_paths: string[] | null;
  note: string | null;
  created_by_person: string | null;
  fuel_depots: { name: string; fuel_types: { name: string } | null } | null;
}

const RECEIPT_SELECT =
  "id, depot_id, received_at, litres, unit_price, total_amount, supplier_name, document_no, attachment_path, extra_attachment_paths, note, created_by_person, " +
  "fuel_depots(name, fuel_types(name))";

async function toRecords(rows: ReceiptRow[]): Promise<AppReceiptRecord[]> {
  const pathsOf = (r: ReceiptRow) => [r.attachment_path, ...(r.extra_attachment_paths ?? [])].filter((p): p is string => !!p);
  const urls = await signFuelAppPhotos(rows.flatMap(pathsOf));
  return rows.map((r) => ({
    id: r.id,
    receivedAt: new Date(r.received_at).toISOString(),
    depotId: r.depot_id,
    depotName: r.fuel_depots?.name ?? "",
    fuelTypeName: r.fuel_depots?.fuel_types?.name ?? "",
    litres: Number(r.litres),
    unitPrice: Number(r.unit_price),
    totalAmount: Number(r.total_amount),
    supplierName: r.supplier_name,
    documentNo: r.document_no,
    photoUrls: pathsOf(r).flatMap((p) => (urls.has(p) ? [urls.get(p)!] : [])),
    note: r.note,
  }));
}

async function readReceiptRow(column: "id" | "client_request_id", value: string): Promise<ReceiptRow | null> {
  const { data, error } = await serviceRole().from("fuel_receipts").select(RECEIPT_SELECT).eq(column, value).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as ReceiptRow | null) ?? null;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------
const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};

function optionalText(value: string | null, max: number, label: string): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed.length > max) invalid422(`${label} ต้องไม่เกิน ${max} ตัวอักษร`);
  return trimmed || null;
}

/**
 * Records a receipt into a depot the caller keeps. Returns `created: false`
 * when `clientRequestId` was already used (idempotent retry).
 */
export async function createAppReceipt(
  personId: string,
  input: CreateAppReceiptInput
): Promise<{ record: AppReceiptRecord; created: boolean }> {
  const conflict = () => new AppFuelError("duplicate_request", "รหัสคำขอนี้ถูกใช้กับรายการอื่นแล้ว", 422);

  // 1. A retry must not be re-judged against the current keepers or stock.
  const existing = await readReceiptRow("client_request_id", input.clientRequestId);
  if (existing) {
    if (existing.created_by_person !== personId) throw conflict();
    return { record: (await toRecords([existing]))[0], created: false };
  }

  // 2. The caller keeps the depot.
  await assertKeeper(personId, input.depotId);

  // 3. Values.
  if (!Number.isFinite(input.litres) || !Number.isFinite(input.unitPrice)) invalid422("ตัวเลขไม่ถูกต้อง");
  const litres = round(input.litres, 2);
  if (!(litres > 0) || litres > MAX_LITRES) invalid422("จำนวนลิตรต้องมากกว่า 0 และไม่เกิน 9,999,999.99");
  const unitPrice = round(input.unitPrice, 4);
  if (unitPrice < 0 || unitPrice > MAX_UNIT_PRICE) invalid422("ราคาต่อลิตรต้องไม่ติดลบและไม่เกิน 99,999.9999");
  const supplierName = optionalText(input.supplierName, 200, "ชื่อผู้ขาย");
  const documentNo = optionalText(input.documentNo, 100, "เลขที่เอกสาร");
  const note = optionalText(input.note, 500, "หมายเหตุ");

  // 4. Photos.
  const paths = [...new Set(input.photoPaths)];
  if (paths.length === 0) throw new AppFuelError("photo_required", "กรุณาแนบรูปเอกสารอย่างน้อย 1 รูป");
  if (paths.length > MAX_PHOTOS) throw new AppFuelError("too_many_photos", `แนบรูปได้ไม่เกิน ${MAX_PHOTOS} รูป`);
  if (!paths.every((p) => isOwnFuelPhotoPath(personId, p))) {
    throw new AppFuelError("photo_not_found", "ไม่พบรูปที่อัปโหลด กรุณาถ่ายรูปใหม่");
  }
  for (const path of paths) await assertOwnFuelPhoto(personId, path);

  // 5. Database rules (depot active, capacity, ...).
  const id = await callFuelRpc<string>("fuel_save_receipt", {
    p_actor: null,
    p_id: null,
    p_depot_id: input.depotId,
    p_received_at: new Date().toISOString(),
    p_litres: litres,
    p_unit_price: unitPrice,
    p_supplier_name: supplierName,
    p_document_no: documentNo,
    p_attachment_path: paths[0],
    p_note: note,
    p_extra_attachment_paths: paths.slice(1),
    p_via: "app",
    p_person_actor: personId,
    p_client_request_id: input.clientRequestId,
  });

  const row = await readReceiptRow("id", id);
  if (!row) throw new Error("บันทึกแล้วแต่ไม่พบรายการ");
  if (row.created_by_person !== personId) throw conflict();
  return { record: (await toRecords([row]))[0], created: true };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
/** Receipts the caller recorded in `month` (`YYYY-MM`, Bangkok), newest first. */
export async function listAppReceipts(
  personId: string,
  month: string
): Promise<{
  month: string;
  summary: { totalLitres: number; totalAmount: number; count: number };
  items: AppReceiptRecord[];
}> {
  const { fromIso, toIso } = bangkokMonthRange(month);
  const { data, error } = await serviceRole()
    .from("fuel_receipts")
    .select(RECEIPT_SELECT)
    .eq("created_by_person", personId)
    .gte("received_at", fromIso)
    .lt("received_at", toIso)
    .order("received_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ReceiptRow[];
  const totalLitres = round(rows.reduce((sum, r) => sum + Number(r.litres), 0), 2);
  const totalAmount = round(rows.reduce((sum, r) => sum + Number(r.total_amount), 0), 2);
  return { month, summary: { totalLitres, totalAmount, count: rows.length }, items: await toRecords(rows) };
}
