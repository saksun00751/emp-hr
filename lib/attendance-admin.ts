import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { bangkokDate } from "./attendance-geo";
import { signedPhotoUrls } from "./attendance-photos";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin view and correction of Clock In/Out records (the Employee App side
 * lives in lib/attendance.ts).
 *
 * Gated by the `employees` resource (read / update / delete) rather than a
 * new permission resource — same
 * precedent as lib/payslips.ts, which reuses the `employees` resource for
 * per-Employee records. `attendance_records` deliberately has no RLS
 * policies (see the add_attendance migration), so reads go through the
 * service-role client after `requirePermission`.
 */

/** The widest date range one request may cover, to keep the query bounded. */
export const MAX_RANGE_DAYS = 93;
/** Hard cap on rows returned; the page says so when it is reached. */
export const MAX_ROWS = 1000;

export type AttendanceStatusFilter = "all" | "open" | "closed" | "out_of_radius";

export interface AttendanceFilter {
  from: string;
  to: string;
  personId: string | null;
  worksiteId: string | null;
  status: AttendanceStatusFilter;
}

export interface AdminAttendanceRow {
  id: string;
  personId: string;
  personName: string;
  worksiteId: string;
  worksiteName: string;
  workDate: string;
  clockInAt: string;
  clockInLatitude: number;
  clockInLongitude: number;
  clockInWithinRadius: boolean;
  clockOutAt: string | null;
  clockOutLatitude: number | null;
  clockOutLongitude: number | null;
  clockOutWithinRadius: boolean | null;
  /** Site chosen at Clock Out; null while open or for older records. */
  clockOutWorksiteName: string | null;
  /** Short-lived signed URLs; null when no photo was taken. */
  clockInPhotoUrl: string | null;
  clockOutPhotoUrl: string | null;
  /** Minutes between clock-in and clock-out; null while still open. */
  workedMinutes: number | null;
}

export interface AttendanceSummary {
  records: number;
  employees: number;
  open: number;
  totalMinutes: number;
  outOfRadius: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUSES: AttendanceStatusFilter[] = ["all", "open", "closed", "out_of_radius"];

function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Turns raw URL search params into a safe filter. Defaults to today
 * (Bangkok); a missing `from` means the single day `to`; swaps a reversed range; clamps the range to
 * {@link MAX_RANGE_DAYS} (keeping `to`). Pure — unit-tested.
 */
export function normalizeAttendanceFilter(
  raw: Record<string, string | string[] | undefined>,
  today: string = bangkokDate(new Date())
): AttendanceFilter {
  let from = firstParam(raw.from) ?? "";
  let to = firstParam(raw.to) ?? "";
  if (!isValidDate(to)) to = today;
  if (!isValidDate(from)) from = to;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) >= MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));

  const uuidish = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
  const status = firstParam(raw.status) as AttendanceStatusFilter | undefined;

  return {
    from,
    to,
    personId: uuidish(firstParam(raw.person)),
    worksiteId: uuidish(firstParam(raw.worksite)),
    status: status && STATUSES.includes(status) ? status : "all",
  };
}

export function workedMinutes(clockInAt: string, clockOutAt: string | null): number | null {
  if (!clockOutAt) return null;
  return Math.max(0, Math.round((Date.parse(clockOutAt) - Date.parse(clockInAt)) / 60_000));
}

/** "8:05" */
export function formatHoursMinutes(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function summarizeAttendance(rows: AdminAttendanceRow[]): AttendanceSummary {
  return {
    records: rows.length,
    employees: new Set(rows.map((r) => r.personId)).size,
    open: rows.filter((r) => r.clockOutAt === null).length,
    totalMinutes: rows.reduce((sum, r) => sum + (r.workedMinutes ?? 0), 0),
    outOfRadius: rows.filter((r) => !r.clockInWithinRadius || r.clockOutWithinRadius === false).length,
  };
}

interface AttendanceDbRow {
  id: string;
  person_id: string;
  worksite_id: string;
  work_date: string;
  clock_in_at: string;
  clock_in_latitude: number;
  clock_in_longitude: number;
  clock_in_within_radius: boolean;
  clock_out_at: string | null;
  clock_out_latitude: number | null;
  clock_out_longitude: number | null;
  clock_out_within_radius: boolean | null;
  clock_in_photo_path: string | null;
  clock_out_photo_path: string | null;
  clock_out_worksite_id: string | null;
  clock_out_worksite: { name: string } | { name: string }[] | null;
  people: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
  worksites: { name: string } | { name: string }[] | null;
}

const COLUMNS = `
  id, person_id, worksite_id, work_date,
  clock_in_at, clock_in_latitude, clock_in_longitude, clock_in_within_radius,
  clock_out_at, clock_out_latitude, clock_out_longitude, clock_out_within_radius,
  clock_in_photo_path, clock_out_photo_path,
  clock_out_worksite_id,
  people ( first_name, last_name ),
  worksites!attendance_records_worksite_id_fkey ( name ),
  clock_out_worksite:worksites!attendance_records_clock_out_worksite_id_fkey ( name )
`;

function one<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

/**
 * Clock In/Out records matching `filter`, newest first, at most
 * {@link MAX_ROWS}. Requires `employees:read`.
 */
export async function listAttendance(
  supabase: SupabaseClient,
  filter: AttendanceFilter
): Promise<{ rows: AdminAttendanceRow[]; truncated: boolean }> {
  await requirePermission(supabase, "employees", "read");

  const admin = createServiceRoleSupabaseClient();
  let query = admin
    .from("attendance_records")
    .select(COLUMNS)
    .gte("work_date", filter.from)
    .lte("work_date", filter.to)
    .order("work_date", { ascending: false })
    .order("clock_in_at", { ascending: false })
    .limit(MAX_ROWS + 1);

  if (filter.personId) query = query.eq("person_id", filter.personId);
  if (filter.worksiteId) query = query.eq("worksite_id", filter.worksiteId);
  if (filter.status === "open") query = query.is("clock_out_at", null);
  if (filter.status === "closed") query = query.not("clock_out_at", "is", null);
  if (filter.status === "out_of_radius") {
    query = query.or("clock_in_within_radius.eq.false,clock_out_within_radius.eq.false");
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const all = (data ?? []) as unknown as AttendanceDbRow[];
  const page = all.slice(0, MAX_ROWS);
  const photoUrls = await signedPhotoUrls(page.flatMap((r) => [r.clock_in_photo_path, r.clock_out_photo_path]));
  const rows = page.map((r) => {
    const person = one(r.people);
    return {
      id: r.id,
      personId: r.person_id,
      personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
      worksiteId: r.worksite_id,
      worksiteName: one(r.worksites)?.name ?? "",
      clockOutWorksiteName: one(r.clock_out_worksite)?.name ?? null,
      workDate: r.work_date,
      clockInAt: r.clock_in_at,
      clockInLatitude: r.clock_in_latitude,
      clockInLongitude: r.clock_in_longitude,
      clockInWithinRadius: r.clock_in_within_radius,
      clockOutAt: r.clock_out_at,
      clockOutLatitude: r.clock_out_latitude,
      clockOutLongitude: r.clock_out_longitude,
      clockOutWithinRadius: r.clock_out_within_radius,
      clockInPhotoUrl: (r.clock_in_photo_path && photoUrls.get(r.clock_in_photo_path)) || null,
      clockOutPhotoUrl: (r.clock_out_photo_path && photoUrls.get(r.clock_out_photo_path)) || null,
      workedMinutes: workedMinutes(r.clock_in_at, r.clock_out_at),
    };
  });
  return { rows, truncated: all.length > MAX_ROWS };
}

export interface AttendanceFilterOptions {
  employees: { id: string; name: string }[];
  worksites: { id: string; name: string; isActive: boolean }[];
}

/** Employees (non-anonymized) and Worksites for the filter dropdowns. Requires `employees:read`. */
export async function listAttendanceFilterOptions(supabase: SupabaseClient): Promise<AttendanceFilterOptions> {
  await requirePermission(supabase, "employees", "read");

  const admin = createServiceRoleSupabaseClient();
  const [people, worksites] = await Promise.all([
    admin.from("people").select("id, first_name, last_name, employments!inner ( id )").is("anonymized_at", null),
    admin.from("worksites").select("id, name, is_active").order("name", { ascending: true }),
  ]);
  if (people.error) throw new Error(people.error.message);
  if (worksites.error) throw new Error(worksites.error.message);

  return {
    employees: (people.data ?? [])
      .map((p) => ({ id: p.id as string, name: `${p.first_name} ${p.last_name}`.trim() }))
      .sort((a, b) => a.name.localeCompare(b.name, "th")),
    worksites: (worksites.data ?? []).map((w) => ({ id: w.id as string, name: w.name as string, isActive: w.is_active as boolean })),
  };
}

// ---------------------------------------------------------------------------
// Admin corrections (edit / delete)
// ---------------------------------------------------------------------------

/** Longest shift an Admin may enter, to catch typos like a wrong date. */
export const MAX_SHIFT_HOURS = 24;

const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

/** `YYYY-MM-DDTHH:mm` in Bangkok time (a `datetime-local` value) → ISO instant. Pure. */
export function bangkokLocalToIso(local: string): string {
  const m = LOCAL_RE.exec(local.trim());
  if (!m || !isValidDate(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59) {
    throw new Error("รูปแบบวันเวลาไม่ถูกต้อง");
  }
  return new Date(`${m[1]}T${m[2]}:${m[3]}:00+07:00`).toISOString();
}

/** ISO instant → `YYYY-MM-DDTHH:mm` in Bangkok time, for a `datetime-local` input. Pure. */
export function isoToBangkokLocal(iso: string): string {
  const shifted = new Date(Date.parse(iso) + 7 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

export interface AttendanceCorrection {
  /** Bangkok local `YYYY-MM-DDTHH:mm`. */
  clockIn: string;
  /** Bangkok local `YYYY-MM-DDTHH:mm`, or null/blank to leave the record open. */
  clockOut: string | null;
}

/**
 * Validates a correction and returns ISO instants. Pure — unit-tested.
 * `now` is injectable for tests.
 */
export function validateCorrection(input: AttendanceCorrection, now: Date = new Date()) {
  const clockInAt = bangkokLocalToIso(input.clockIn);
  const clockOutAt = input.clockOut?.trim() ? bangkokLocalToIso(input.clockOut) : null;
  const nowMs = now.getTime();

  if (Date.parse(clockInAt) > nowMs) throw new Error("เวลาเข้างานต้องไม่อยู่ในอนาคต");
  if (clockOutAt) {
    if (Date.parse(clockOutAt) > nowMs) throw new Error("เวลาเลิกงานต้องไม่อยู่ในอนาคต");
    if (Date.parse(clockOutAt) <= Date.parse(clockInAt)) throw new Error("เวลาเลิกงานต้องหลังเวลาเข้างาน");
    if (Date.parse(clockOutAt) - Date.parse(clockInAt) > MAX_SHIFT_HOURS * 3_600_000) {
      throw new Error(`ช่วงเวลาทำงานต้องไม่เกิน ${MAX_SHIFT_HOURS} ชั่วโมง`);
    }
  }
  return { clockInAt, clockOutAt, workDate: bangkokDate(new Date(clockInAt)) };
}

/**
 * Corrects a record's times. Requires `employees:update`.
 *
 * Location evidence is never invented: clock-in GPS is untouched, and an
 * existing clock-out keeps its GPS. Only when an Admin closes a record the
 * Employee forgot to clock out of — the schema requires clock-out
 * coordinates — the clock-in position and radius result are reused, and the
 * UI tells the Admin so. Re-opening a closed record is not supported.
 */
export async function updateAttendanceRecord(
  supabase: SupabaseClient,
  id: string,
  input: AttendanceCorrection
): Promise<void> {
  await requirePermission(supabase, "employees", "update");
  const { clockInAt, clockOutAt, workDate } = validateCorrection(input);

  const admin = createServiceRoleSupabaseClient();
  const { data: current, error: readError } = await admin
    .from("attendance_records")
    .select("id, clock_in_latitude, clock_in_longitude, clock_in_within_radius, clock_out_at")
    .eq("id", id)
    .maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!current) throw new Error("ไม่พบบันทึกนี้");
  if (current.clock_out_at && !clockOutAt) throw new Error("บันทึกนี้เลิกงานแล้ว กรุณาระบุเวลาเลิกงาน");

  const patch: Record<string, unknown> = {
    clock_in_at: clockInAt,
    work_date: workDate,
    updated_at: new Date().toISOString(),
  };
  if (clockOutAt) {
    patch.clock_out_at = clockOutAt;
    if (!current.clock_out_at) {
      patch.clock_out_latitude = current.clock_in_latitude;
      patch.clock_out_longitude = current.clock_in_longitude;
      patch.clock_out_within_radius = current.clock_in_within_radius;
    }
  }

  const { error } = await admin.from("attendance_records").update(patch).eq("id", id);
  if (error?.code === "23505") throw new Error("วันที่เลือกมีบันทึกที่ยังไม่ได้เลิกงานอยู่แล้ว");
  if (error) throw new Error(error.message);
}

/** Permanently deletes a record. Requires `employees:delete`. */
export async function deleteAttendanceRecord(supabase: SupabaseClient, id: string): Promise<void> {
  await requirePermission(supabase, "employees", "delete");

  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("attendance_records").delete().eq("id", id).select("id");
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error("ไม่พบบันทึกนี้");
}
