import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { bangkokDate, distanceMeters, type Coordinates } from "./attendance-geo";
import { assertOwnPhoto, signedPhotoUrls } from "./attendance-photos";

/**
 * Attendance (CONTEXT.md: Clock In / Clock Out; emp-app spec ticket 04).
 * Called only by the Employee App API Route Handlers (never by the admin
 * web app — no admin UI for attendance exists yet), always with a
 * `person_id` that came from a verified Employee App Access Token
 * (`lib/employee-app-auth.ts`'s `requireEmployeeApp`), never from
 * client-supplied input. Always uses the service-role client: Employees
 * have no `auth.users` row to evaluate `authenticated`-role RLS against
 * (ADR-0004), and `attendance_records`/`employments.home_worksite_id`
 * carry no such policies (see the migration's RLS comment).
 */

export type AttendanceErrorCode =
  | "worksite_required"
  | "worksite_not_found"
  | "already_clocked_in"
  | "not_clocked_in"
  | "previous_day_open"
  | "out_of_radius";

export class AttendanceError extends Error {
  constructor(
    public readonly code: AttendanceErrorCode,
    message: string
  ) {
    super(message);
    this.name = "AttendanceError";
  }
}

const WORKSITE_REQUIRED_ERROR = "กรุณาเลือกไซต์งานที่จะลงเวลา";
const WORKSITE_NOT_FOUND_ERROR = "ไม่พบไซต์งานนี้ หรือไซต์ถูกปิดใช้งานแล้ว กรุณาเลือกใหม่";
const ALREADY_CLOCKED_IN_ERROR = "คุณเข้างานไว้แล้วและยังไม่ได้เลิกงาน";
const NOT_CLOCKED_IN_ERROR = "คุณยังไม่ได้เข้างานในวันนี้";
const PREVIOUS_DAY_OPEN_ERROR =
  "คุณเข้างานไว้เมื่อวันก่อนและยังไม่ได้เลิกงาน ไม่สามารถลงเวลาข้ามวันได้ กรุณาส่งคำขอแก้ไขเวลาเลิกงาน";

function outOfRadiusMessage(distance: number, radiusMeters: number): string {
  return `คุณอยู่ห่างจากไซต์งาน ${Math.round(distance)} เมตร (รัศมีที่กำหนด ${radiusMeters} เมตร)`;
}

interface WorksiteGeofence {
  id: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  enforceRadius: boolean;
  isActive: boolean;
}

async function fetchWorksiteById(worksiteId: string): Promise<WorksiteGeofence | null> {
  const admin = createServiceRoleSupabaseClient();
  const { data: worksite, error } = await admin
    .from("worksites")
    .select("id, latitude, longitude, radius_meters, enforce_radius, is_active")
    .eq("id", worksiteId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!worksite) {
    return null;
  }

  return {
    id: worksite.id,
    latitude: worksite.latitude,
    longitude: worksite.longitude,
    radiusMeters: worksite.radius_meters,
    enforceRadius: worksite.enforce_radius,
    isActive: worksite.is_active,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The Worksite the Employee picked in the app. Must exist and be active —
 * the radius check then runs against *this* site (see checkRadius).
 */
async function requireSelectedWorksite(worksiteId: string | null | undefined): Promise<WorksiteGeofence> {
  if (!worksiteId) {
    throw new AttendanceError("worksite_required", WORKSITE_REQUIRED_ERROR);
  }
  const worksite = UUID_RE.test(worksiteId) ? await fetchWorksiteById(worksiteId) : null;
  if (!worksite || !worksite.isActive) {
    throw new AttendanceError("worksite_not_found", WORKSITE_NOT_FOUND_ERROR);
  }
  return worksite;
}

export interface SelectableWorksite {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  enforceRadius: boolean;
  /** The Employment's Home Worksite, if one is set — listed first. */
  isHome: boolean;
}

/** Every active Worksite the Employee may pick at Clock In, Home Worksite first, then by name. */
export async function listSelectableWorksites(personId: string): Promise<SelectableWorksite[]> {
  const admin = createServiceRoleSupabaseClient();
  const [sites, employment] = await Promise.all([
    admin
      .from("worksites")
      .select("id, name, latitude, longitude, radius_meters, enforce_radius")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    admin.from("employments").select("home_worksite_id").eq("person_id", personId).maybeSingle(),
  ]);
  if (sites.error) throw new Error(sites.error.message);
  if (employment.error) throw new Error(employment.error.message);

  const homeId = employment.data?.home_worksite_id ?? null;
  return (sites.data ?? [])
    .map((w) => ({
      id: w.id as string,
      name: w.name as string,
      latitude: w.latitude as number,
      longitude: w.longitude as number,
      radiusMeters: w.radius_meters as number,
      enforceRadius: w.enforce_radius as boolean,
      isHome: w.id === homeId,
    }))
    .sort((a, b) => Number(b.isHome) - Number(a.isHome));
}

/**
 * `enforce_radius = true`: rejects out-of-radius with `out_of_radius`.
 * `enforce_radius = false`: still returns whether it was within radius, so
 * the caller can record it, but never rejects on distance alone.
 */
function checkRadius(worksite: WorksiteGeofence, coordinates: Coordinates): boolean {
  const distance = distanceMeters(coordinates, worksite);
  const withinRadius = distance <= worksite.radiusMeters;

  if (!withinRadius && worksite.enforceRadius) {
    throw new AttendanceError("out_of_radius", outOfRadiusMessage(distance, worksite.radiusMeters));
  }

  return withinRadius;
}

async function findOpenRecord(personId: string) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("attendance_records")
    .select("id, worksite_id, clock_in_at, work_date")
    .eq("person_id", personId)
    .is("clock_out_at", null)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export interface AttendanceRecord {
  id: string;
  workDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  worksiteId: string;
  worksiteName: string;
  /** Site chosen at Clock Out (null while open, or for records closed before it was recorded). */
  clockOutWorksiteId: string | null;
  clockOutWorksiteName: string | null;
  /** Short-lived signed URLs (private bucket), regenerated on every read; null when no photo was sent. */
  clockInPhotoUrl: string | null;
  clockOutPhotoUrl: string | null;
}

const ATTENDANCE_RECORD_COLUMNS =
  "id, work_date, clock_in_at, clock_out_at, worksite_id, clock_out_worksite_id, clock_in_photo_path, clock_out_photo_path, worksites!attendance_records_worksite_id_fkey ( name ), clock_out_worksite:worksites!attendance_records_clock_out_worksite_id_fkey ( name )";

interface AttendanceRecordRow {
  id: string;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  worksite_id: string;
  clock_in_photo_path: string | null;
  clock_out_photo_path: string | null;
  clock_out_worksite_id: string | null;
  worksites: { name: string } | { name: string }[] | null;
  clock_out_worksite: { name: string } | { name: string }[] | null;
}

/** Maps rows and signs all their photo paths in one storage request. */
async function toAttendanceRecords(rows: AttendanceRecordRow[]): Promise<AttendanceRecord[]> {
  const urls = await signedPhotoUrls(rows.flatMap((r) => [r.clock_in_photo_path, r.clock_out_photo_path]));
  return rows.map((row) => {
    const worksite = Array.isArray(row.worksites) ? row.worksites[0] : row.worksites;
    const outSite = Array.isArray(row.clock_out_worksite) ? row.clock_out_worksite[0] : row.clock_out_worksite;
    return {
      id: row.id,
      workDate: row.work_date,
      clockInAt: row.clock_in_at,
      clockOutAt: row.clock_out_at,
      worksiteId: row.worksite_id,
      worksiteName: worksite?.name ?? "",
      clockOutWorksiteId: row.clock_out_worksite_id,
      clockOutWorksiteName: outSite?.name ?? null,
      clockInPhotoUrl: (row.clock_in_photo_path && urls.get(row.clock_in_photo_path)) || null,
      clockOutPhotoUrl: (row.clock_out_photo_path && urls.get(row.clock_out_photo_path)) || null,
    };
  });
}

async function toAttendanceRecord(row: AttendanceRecordRow): Promise<AttendanceRecord> {
  return (await toAttendanceRecords([row]))[0];
}

/**
 * Records a Clock In at the Worksite the Employee selected. Throws
 * `worksite_required`, `worksite_not_found`, `already_clocked_in`, or
 * `out_of_radius`; with a `photoPath`, also `AttendancePhotoError` unless it
 * is a photo this Employee uploaded via POST /attendance/photos.
 */
export async function clockIn(
  personId: string,
  coordinates: Coordinates,
  photoPath: string | null = null,
  worksiteId: string | null = null
): Promise<AttendanceRecord> {
  const worksite = await requireSelectedWorksite(worksiteId);
  if (photoPath) await assertOwnPhoto(personId, photoPath);

  const openRecord = await findOpenRecord(personId);
  if (openRecord) {
    if (openRecord.work_date !== bangkokDate(new Date())) {
      throw new AttendanceError("previous_day_open", PREVIOUS_DAY_OPEN_ERROR);
    }
    throw new AttendanceError("already_clocked_in", ALREADY_CLOCKED_IN_ERROR);
  }

  const withinRadius = checkRadius(worksite, coordinates);

  const now = new Date();
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("attendance_records")
    .insert({
      person_id: personId,
      worksite_id: worksite.id,
      work_date: bangkokDate(now),
      clock_in_at: now.toISOString(),
      clock_in_latitude: coordinates.latitude,
      clock_in_longitude: coordinates.longitude,
      clock_in_within_radius: withinRadius,
      clock_in_photo_path: photoPath,
    })
    .select(ATTENDANCE_RECORD_COLUMNS)
    .single();

  if (error || !data) {
    // The partial unique index (one open record per person) is the last
    // line of defense against a race between the findOpenRecord check
    // above and this insert; report it the same way as the pre-check.
    if (error?.code === "23505") {
      throw new AttendanceError("already_clocked_in", ALREADY_CLOCKED_IN_ERROR);
    }
    throw new Error(error?.message ?? "ไม่สามารถบันทึกการเข้างานได้");
  }

  return toAttendanceRecord(data);
}

/**
 * Records a Clock Out against the open record, at the Worksite the Employee
 * selected (may differ from the Clock In site). Throws `worksite_required`,
 * `worksite_not_found`, `not_clocked_in` or `out_of_radius` (and photo errors, as clockIn).
 */
export async function clockOut(
  personId: string,
  coordinates: Coordinates,
  photoPath: string | null = null,
  worksiteId: string | null = null
): Promise<AttendanceRecord> {
  const worksite = await requireSelectedWorksite(worksiteId);
  if (photoPath) await assertOwnPhoto(personId, photoPath);
  const openRecord = await findOpenRecord(personId);
  if (!openRecord) {
    throw new AttendanceError("not_clocked_in", NOT_CLOCKED_IN_ERROR);
  }
  // Shifts may not span days: a Clock Out must fall on the Bangkok-local day of the Clock In.
  if (openRecord.work_date !== bangkokDate(new Date())) {
    throw new AttendanceError("previous_day_open", PREVIOUS_DAY_OPEN_ERROR);
  }

  const withinRadius = checkRadius(worksite, coordinates);

  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("attendance_records")
    .update({
      clock_out_at: new Date().toISOString(),
      clock_out_latitude: coordinates.latitude,
      clock_out_longitude: coordinates.longitude,
      clock_out_within_radius: withinRadius,
      clock_out_photo_path: photoPath,
      clock_out_worksite_id: worksite.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", openRecord.id)
    .select(ATTENDANCE_RECORD_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่สามารถบันทึกการเลิกงานได้");
  }

  return toAttendanceRecord(data);
}

export type TodayStatus =
  | { status: "not_clocked_in" }
  | { status: "clocked_in"; record: AttendanceRecord }
  | { status: "clocked_out"; record: AttendanceRecord };

/**
 * An open record (regardless of which date it started) always wins, so a
 * forgotten Clock Out from a previous day still reports as `clocked_in`
 * (it can only be closed via an attendance correction request). Otherwise falls back to today's (closed) record, if any.
 */
export async function getTodayStatus(personId: string): Promise<TodayStatus> {
  const admin = createServiceRoleSupabaseClient();

  const { data: openRow, error: openError } = await admin
    .from("attendance_records")
    .select(ATTENDANCE_RECORD_COLUMNS)
    .eq("person_id", personId)
    .is("clock_out_at", null)
    .maybeSingle();

  if (openError) {
    throw new Error(openError.message);
  }
  if (openRow) {
    return { status: "clocked_in", record: await toAttendanceRecord(openRow) };
  }

  const { data: todayRow, error: todayError } = await admin
    .from("attendance_records")
    .select(ATTENDANCE_RECORD_COLUMNS)
    .eq("person_id", personId)
    .eq("work_date", bangkokDate(new Date()))
    .maybeSingle();

  if (todayError) {
    throw new Error(todayError.message);
  }
  if (todayRow) {
    return { status: "clocked_out", record: await toAttendanceRecord(todayRow) };
  }

  return { status: "not_clocked_in" };
}

export interface HistoryRange {
  from?: string;
  to?: string;
}

/** Past records, most recent first. `range` bounds are inclusive Bangkok-local dates (`YYYY-MM-DD`). */
export async function getHistory(personId: string, range: HistoryRange = {}): Promise<AttendanceRecord[]> {
  const admin = createServiceRoleSupabaseClient();

  let query = admin
    .from("attendance_records")
    .select(ATTENDANCE_RECORD_COLUMNS)
    .eq("person_id", personId)
    .order("work_date", { ascending: false })
    .order("clock_in_at", { ascending: false });

  if (range.from) {
    query = query.gte("work_date", range.from);
  }
  if (range.to) {
    query = query.lte("work_date", range.to);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(error.message);
  }

  return toAttendanceRecords(data ?? []);
}
