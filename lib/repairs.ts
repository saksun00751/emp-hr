import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { assertOwnRepairPhotos, MAX_REPAIR_PHOTOS, signedRepairPhotoUrls } from "./repair-photos";
import { notifyPerson } from "./line";

export { PermissionDeniedError } from "./permissions";

/**
 * Repairs (แจ้งซ่อม): an Employee asks the company to approve the cost of a
 * repair through the Employee App, and back office approves or rejects it
 * (like leave). It is an expense approval, not a repair-shop job: nothing here
 * tracks who fixes the item or when. Employee-side functions use the
 * service-role client keyed by the `person_id` of a verified Employee App
 * Access Token (same posture as lib/leave.ts); admin-side functions use
 * `requireCan` on the `repairs` permission-matrix resource. Repair Types live
 * in lib/repair-types.ts.
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "repairs", action);
}

export const REPAIR_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type RepairStatus = (typeof REPAIR_STATUSES)[number];
export type RepairDecision = "approved" | "rejected";

export const REPAIR_STATUS_LABELS: Record<RepairStatus, string> = {
  pending: "รออนุมัติ",
  approved: "อนุมัติ",
  rejected: "ไม่อนุมัติ",
  cancelled: "ยกเลิก",
};

export class RepairError extends Error {
  constructor(
    public readonly code:
      | "invalid_request"
      | "type_not_found"
      | "vehicle_not_found"
      | "not_pending"
      | "not_found",
    message: string
  ) {
    super(message);
    this.name = "RepairError";
  }
}

const MAX_ITEM_NAME = 150;
const MAX_DESCRIPTION = 2000;
const MAX_NOTE = 2000;

// ---- Shapes ----

export interface AppRepairType {
  id: string;
  name: string;
}

export interface AppRepairVehicle {
  id: string;
  licensePlate: string;
  label: string;
  isMine: boolean;
}

export interface RepairRequest {
  id: string;
  requestNo: number;
  repairTypeId: string;
  repairTypeName: string;
  vehicleId: string | null;
  itemName: string;
  /** Date of the report, `YYYY-MM-DD` (Bangkok). */
  repairDate: string;
  description: string;
  /** Signed, time-limited URLs (private bucket), regenerated on every read. */
  photoUrls: string[];
  status: RepairStatus;
  /** The repair cost the Employee is asking the company to approve, in baht. */
  cost: number;
  /** Back office's note on the decision (the reason when rejected). */
  decisionNote: string | null;
  decidedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface AdminRepairRequest extends RepairRequest {
  personId: string;
  personName: string;
  photoPaths: string[];
}

interface RepairRow {
  id: string;
  request_no: number;
  person_id: string;
  repair_type_id: string;
  vehicle_id: string | null;
  item_name: string;
  repair_date: string;
  description: string;
  photo_paths: string[];
  status: RepairStatus;
  cost: number | string;
  decision_note: string | null;
  decided_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  repair_types: { name: string } | { name: string }[] | null;
  people?: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
}

const REPAIR_COLUMNS = `
  id, request_no, person_id, repair_type_id, vehicle_id, item_name, repair_date, description,
  photo_paths, status, cost, decision_note, decided_at, cancelled_at, created_at,
  repair_types ( name )
`;
const ADMIN_REPAIR_COLUMNS = `${REPAIR_COLUMNS}, people ( first_name, last_name )`;

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function toRepairRequest(row: RepairRow, urls: Map<string, string>): RepairRequest {
  return {
    id: row.id,
    requestNo: Number(row.request_no),
    repairTypeId: row.repair_type_id,
    repairTypeName: one(row.repair_types)?.name ?? "",
    vehicleId: row.vehicle_id,
    itemName: row.item_name,
    repairDate: row.repair_date,
    description: row.description,
    photoUrls: row.photo_paths.map((p) => urls.get(p)).filter((u): u is string => !!u),
    status: row.status,
    cost: Number(row.cost),
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
  };
}

async function toRepairRequests(rows: RepairRow[]): Promise<RepairRequest[]> {
  const urls = await signedRepairPhotoUrls(rows.flatMap((r) => r.photo_paths));
  return rows.map((row) => toRepairRequest(row, urls));
}

// ---- Employee side ----

/** Active Repair Types for the app's picker, in the admin's order. */
export async function listAppRepairTypes(): Promise<AppRepairType[]> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_types")
    .select("id, name")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((t) => ({ id: t.id, name: t.name }));
}

/** Active company vehicles, the caller's assigned one first. */
export async function listAppRepairVehicles(personId: string): Promise<AppRepairVehicle[]> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("vehicles")
    .select("id, license_plate, brand, model, assigned_employee_id")
    .eq("is_active", true);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((v) => ({
      id: v.id as string,
      licensePlate: v.license_plate as string,
      label: `${v.license_plate} · ${v.brand} ${v.model}`,
      isMine: v.assigned_employee_id === personId,
    }))
    .sort((a, b) => Number(b.isMine) - Number(a.isMine) || a.licensePlate.localeCompare(b.licensePlate, "th"));
}

export interface SubmitRepairInput {
  repairTypeId: string;
  /** A company vehicle; when set the item name is derived from it. */
  vehicleId?: string | null;
  /** Free-text equipment name, required when no vehicle is chosen. */
  itemName?: string | null;
  /** Date of the report `YYYY-MM-DD` (Bangkok); blank = today. Never in the future. */
  repairDate?: string | null;
  /** The repair cost being requested, in baht; required and above zero. */
  cost: string | number | null;
  description: string;
  photoPaths?: string[];
  /** Idempotency key: resubmitting the same id returns the original request. */
  clientRequestId?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Today's date in Bangkok as `YYYY-MM-DD`. */
export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

/** A real calendar date, not after `today`; blank = `today`. Pure — unit-tested. */
export function parseRepairDate(raw: string | null | undefined, today: string): string {
  const value = (raw ?? "").trim();
  if (!value) return today;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid) throw new RepairError("invalid_request", "วันที่แจ้งซ่อมไม่ถูกต้อง");
  if (value > today) throw new RepairError("invalid_request", "วันที่แจ้งซ่อมต้องไม่เกินวันนี้");
  return value;
}

/** Validates and normalises the free-text parts of a submission. Pure — unit-tested. */
export function parseSubmitInput(input: SubmitRepairInput, today: string = bangkokToday()) {
  if (!UUID_RE.test(input.repairTypeId ?? "")) throw new RepairError("invalid_request", "กรุณาเลือกประเภทการซ่อม");
  if (input.vehicleId != null && !UUID_RE.test(input.vehicleId)) throw new RepairError("invalid_request", "รถที่เลือกไม่ถูกต้อง");
  const description = (input.description ?? "").trim();
  if (!description) throw new RepairError("invalid_request", "กรุณากรอกอาการ / รายละเอียด");
  if (description.length > MAX_DESCRIPTION) {
    throw new RepairError("invalid_request", `อาการ / รายละเอียดยาวเกินไป (ไม่เกิน ${MAX_DESCRIPTION} ตัวอักษร)`);
  }
  const itemName = (input.itemName ?? "").trim().replace(/\s+/g, " ");
  if (itemName.length > MAX_ITEM_NAME) {
    throw new RepairError("invalid_request", `ชื่ออุปกรณ์ยาวเกินไป (ไม่เกิน ${MAX_ITEM_NAME} ตัวอักษร)`);
  }
  if (!input.vehicleId && !itemName) throw new RepairError("invalid_request", "กรุณาเลือกหรือระบุอุปกรณ์ที่ต้องการแจ้งซ่อม");
  const photoPaths = [...new Set(input.photoPaths ?? [])];
  if (photoPaths.length > MAX_REPAIR_PHOTOS) {
    throw new RepairError("invalid_request", `แนบรูปได้สูงสุด ${MAX_REPAIR_PHOTOS} รูป`);
  }
  if (input.clientRequestId && !UUID_RE.test(input.clientRequestId)) {
    throw new RepairError("invalid_request", "client_request_id ไม่ถูกต้อง");
  }
  return { description, itemName, photoPaths, repairDate: parseRepairDate(input.repairDate, today), cost: parseRequestedCost(input.cost) };
}

/** Submits a Repair Request. The Employee App sends photos first (POST /repair/photos) and passes their paths. */
export async function submitRepair(personId: string, input: SubmitRepairInput): Promise<RepairRequest> {
  const { description, itemName, photoPaths, repairDate, cost } = parseSubmitInput(input);
  const admin = createServiceRoleSupabaseClient();

  if (input.clientRequestId) {
    const { data: existing, error } = await admin
      .from("repair_requests")
      .select(REPAIR_COLUMNS)
      .eq("person_id", personId)
      .eq("client_request_id", input.clientRequestId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (existing) return (await toRepairRequests([existing as unknown as RepairRow]))[0];
  }

  const { data: type, error: typeError } = await admin
    .from("repair_types")
    .select("id")
    .eq("id", input.repairTypeId)
    .eq("is_active", true)
    .maybeSingle();
  if (typeError) throw new Error(typeError.message);
  if (!type) throw new RepairError("type_not_found", "ไม่พบประเภทการซ่อมนี้ หรือปิดใช้งานแล้ว");

  let finalItemName = itemName;
  let vehicleId: string | null = null;
  if (input.vehicleId) {
    const { data: vehicle, error } = await admin
      .from("vehicles")
      .select("id, license_plate, brand, model")
      .eq("id", input.vehicleId)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!vehicle) throw new RepairError("vehicle_not_found", "ไม่พบรถคันนี้ หรือเลิกใช้งานแล้ว");
    vehicleId = vehicle.id;
    finalItemName = `${vehicle.license_plate} · ${vehicle.brand} ${vehicle.model}`;
  }

  await assertOwnRepairPhotos(personId, photoPaths);

  const { data, error } = await admin
    .from("repair_requests")
    .insert({
      person_id: personId,
      repair_type_id: input.repairTypeId,
      vehicle_id: vehicleId,
      item_name: finalItemName,
      repair_date: repairDate,
      cost,
      description,
      photo_paths: photoPaths,
      client_request_id: input.clientRequestId ?? null,
    })
    .select(REPAIR_COLUMNS)
    .single();

  if (error?.code === "23505" && input.clientRequestId) {
    // Lost a race with a concurrent identical submission — return the winner.
    const { data: winner } = await admin
      .from("repair_requests")
      .select(REPAIR_COLUMNS)
      .eq("person_id", personId)
      .eq("client_request_id", input.clientRequestId)
      .maybeSingle();
    if (winner) return (await toRepairRequests([winner as unknown as RepairRow]))[0];
  }
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถส่งแจ้งซ่อมได้");

  return (await toRepairRequests([data as unknown as RepairRow]))[0];
}

/** The Employee's own Repair Requests, most recent first. */
export async function listMyRepairs(personId: string): Promise<RepairRequest[]> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_requests")
    .select(REPAIR_COLUMNS)
    .eq("person_id", personId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return toRepairRequests((data ?? []) as unknown as RepairRow[]);
}

/** Cancels the Employee's own request, only while it is still `pending`. */
export async function cancelMyRepair(personId: string, requestId: string): Promise<RepairRequest> {
  if (!UUID_RE.test(requestId)) throw new RepairError("not_found", "ไม่พบรายการแจ้งซ่อมนี้");
  const now = new Date().toISOString();
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_requests")
    .update({ status: "cancelled", cancelled_at: now, updated_at: now })
    .eq("id", requestId)
    .eq("person_id", personId)
    .eq("status", "pending")
    .select(REPAIR_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    throw new RepairError("not_pending", "ยกเลิกได้เฉพาะรายการที่ยังรออนุมัติเท่านั้น");
  }
  return (await toRepairRequests([data as unknown as RepairRow]))[0];
}

// ---- Admin side ----

export interface RepairListFilter {
  status?: RepairStatus | null;
  repairTypeId?: string | null;
}

/** Repair Requests across all Employees, newest first. Requires `repairs:read`. */
export async function listAllRepairs(supabase: SupabaseClient, filter: RepairListFilter = {}): Promise<AdminRepairRequest[]> {
  await requireCan(supabase, "read");

  let query = supabase.from("repair_requests").select(ADMIN_REPAIR_COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (filter.status) query = query.eq("status", filter.status);
  if (filter.repairTypeId) query = query.eq("repair_type_id", filter.repairTypeId);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as RepairRow[];
  const urls = await signedRepairPhotoUrls(rows.flatMap((r) => r.photo_paths));
  return rows.map((row) => {
    const person = one(row.people);
    return {
      ...toRepairRequest(row, urls),
      personId: row.person_id,
      personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
      photoPaths: row.photo_paths,
    };
  });
}

/** Counts of requests per status, for the list header. Requires `repairs:read`. */
export async function countRepairsByStatus(supabase: SupabaseClient): Promise<Record<RepairStatus, number>> {
  await requireCan(supabase, "read");
  const counts = Object.fromEntries(REPAIR_STATUSES.map((s) => [s, 0])) as Record<RepairStatus, number>;
  const { data, error } = await supabase.from("repair_requests").select("status");
  if (error) throw new Error(error.message);
  for (const row of data ?? []) counts[row.status as RepairStatus] += 1;
  return counts;
}

/**
 * Approves or rejects a pending Repair Request. Requires `repairs:update`.
 * A rejection needs a reason (the Employee sees it); an approval note is
 * optional. The write is conditional on `pending`, so a request already
 * decided (or cancelled by the Employee meanwhile) throws `not_pending`.
 */
export async function decideRepair(
  supabase: SupabaseClient,
  requestId: string,
  decision: RepairDecision,
  note: string | null
): Promise<AdminRepairRequest> {
  await requireCan(supabase, "update");
  if (decision !== "approved" && decision !== "rejected") throw new RepairError("invalid_request", "ผลการพิจารณาไม่ถูกต้อง");
  if (!UUID_RE.test(requestId)) throw new RepairError("not_found", "ไม่พบรายการแจ้งซ่อมนี้");
  const decisionNote = cleanText(note, MAX_NOTE, "หมายเหตุ");
  if (decision === "rejected" && !decisionNote) throw new RepairError("invalid_request", "กรุณาระบุเหตุผลที่ไม่อนุมัติ");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("ยังไม่ได้เข้าสู่ระบบ");

  const now = new Date().toISOString();
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("repair_requests")
    .update({ status: decision, decision_note: decisionNote, decided_by: user.id, decided_at: now, updated_at: now })
    .eq("id", requestId)
    .eq("status", "pending")
    .select(ADMIN_REPAIR_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const { data: exists } = await createServiceRoleSupabaseClient().from("repair_requests").select("id").eq("id", requestId).maybeSingle();
    if (!exists) throw new RepairError("not_found", "ไม่พบรายการแจ้งซ่อมนี้");
    throw new RepairError("not_pending", "รายการนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");
  }

  const row = data as unknown as RepairRow;
  void notifyPerson(
    row.person_id,
    `${decision === "approved" ? "คำขอแจ้งซ่อมของท่านได้รับการอนุมัติแล้ว" : "คำขอแจ้งซ่อมของท่านไม่ได้รับการอนุมัติ"}\n${row.item_name}${decisionNote ? `\nหมายเหตุ: ${decisionNote}` : ""}`,
  );
  const urls = await signedRepairPhotoUrls(row.photo_paths);
  const person = one(row.people);
  return {
    ...toRepairRequest(row, urls),
    personId: row.person_id,
    personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
    photoPaths: row.photo_paths,
  };
}

function cleanText(raw: string | null | undefined, max: number, label: string): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (value.length > max) throw new RepairError("invalid_request", `${label}ยาวเกินไป (ไม่เกิน ${max} ตัวอักษร)`);
  return value;
}

/** Parses a cost in baht (0 – 99,999,999.99, commas allowed); blank = none. Pure — unit-tested. */
export function parseCost(raw: string | number | null | undefined): number | null {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return null;
  const value = typeof raw === "number" ? raw : Number(raw.trim().replace(/,/g, ""));
  if (!Number.isFinite(value)) throw new RepairError("invalid_request", "ค่าใช้จ่ายต้องเป็นตัวเลข");
  if (value < 0 || value > 99_999_999.99) throw new RepairError("invalid_request", "ค่าใช้จ่ายไม่ถูกต้อง");
  return Math.round(value * 100) / 100;
}

/** The requested amount: required, above zero. Pure — unit-tested. */
export function parseRequestedCost(raw: string | number | null | undefined): number {
  const value = parseCost(raw);
  if (value == null) throw new RepairError("invalid_request", "กรุณาระบุค่าใช้จ่ายในการซ่อม");
  if (value <= 0) throw new RepairError("invalid_request", "ค่าใช้จ่ายในการซ่อมต้องมากกว่า 0");
  return value;
}
