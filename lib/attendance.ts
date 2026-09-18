import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { bangkokDate, distanceMeters, type Coordinates } from "./attendance-geo";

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
  | "no_home_worksite"
  | "already_clocked_in"
  | "not_clocked_in"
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

const NO_HOME_WORKSITE_ERROR =
  "คุณยังไม่ได้รับมอบหมายไซต์งาน กรุณาติดต่อผู้ดูแลระบบ";
const ALREADY_CLOCKED_IN_ERROR = "คุณเข้างานไว้แล้วและยังไม่ได้เลิกงาน";
const NOT_CLOCKED_IN_ERROR = "คุณยังไม่ได้เข้างานในวันนี้";

function outOfRadiusMessage(distance: number, radiusMeters: number): string {
  return `คุณอยู่ห่างจากไซต์งาน ${Math.round(distance)} เมตร (รัศมีที่กำหนด ${radiusMeters} เมตร)`;
}

interface HomeWorksite {
  id: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  enforceRadius: boolean;
}

async function fetchWorksiteById(worksiteId: string): Promise<HomeWorksite | null> {
  const admin = createServiceRoleSupabaseClient();
  const { data: worksite, error } = await admin
    .from("worksites")
    .select("id, latitude, longitude, radius_meters, enforce_radius")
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
  };
}

async function requireHomeWorksite(personId: string): Promise<HomeWorksite> {
  const admin = createServiceRoleSupabaseClient();

  const { data: employment, error: employmentError } = await admin
    .from("employments")
    .select("home_worksite_id")
    .eq("person_id", personId)
    .maybeSingle();

  if (employmentError) {
    throw new Error(employmentError.message);
  }
  if (!employment?.home_worksite_id) {
    throw new AttendanceError("no_home_worksite", NO_HOME_WORKSITE_ERROR);
  }

  const worksite = await fetchWorksiteById(employment.home_worksite_id);
  if (!worksite) {
    throw new AttendanceError("no_home_worksite", NO_HOME_WORKSITE_ERROR);
  }

  return worksite;
}

/**
 * `enforce_radius = true`: rejects out-of-radius with `out_of_radius`.
 * `enforce_radius = false`: still returns whether it was within radius, so
 * the caller can record it, but never rejects on distance alone.
 */
function checkRadius(worksite: HomeWorksite, coordinates: Coordinates): boolean {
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
    .select("id, worksite_id, clock_in_at")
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
}

const ATTENDANCE_RECORD_COLUMNS =
  "id, work_date, clock_in_at, clock_out_at, worksite_id, worksites ( name )";

interface AttendanceRecordRow {
  id: string;
  work_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  worksite_id: string;
  worksites: { name: string } | { name: string }[] | null;
}

function toAttendanceRecord(row: AttendanceRecordRow): AttendanceRecord {
  const worksite = Array.isArray(row.worksites) ? row.worksites[0] : row.worksites;
  return {
    id: row.id,
    workDate: row.work_date,
    clockInAt: row.clock_in_at,
    clockOutAt: row.clock_out_at,
    worksiteId: row.worksite_id,
    worksiteName: worksite?.name ?? "",
  };
}

/** Records a Clock In. Throws `no_home_worksite`, `already_clocked_in`, or `out_of_radius`. */
export async function clockIn(personId: string, coordinates: Coordinates): Promise<AttendanceRecord> {
  const worksite = await requireHomeWorksite(personId);

  const openRecord = await findOpenRecord(personId);
  if (openRecord) {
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

/** Records a Clock Out against the open record. Throws `not_clocked_in` or `out_of_radius`. */
export async function clockOut(personId: string, coordinates: Coordinates): Promise<AttendanceRecord> {
  const openRecord = await findOpenRecord(personId);
  if (!openRecord) {
    throw new AttendanceError("not_clocked_in", NOT_CLOCKED_IN_ERROR);
  }

  const worksite = await fetchWorksiteById(openRecord.worksite_id);
  if (!worksite) {
    throw new AttendanceError("no_home_worksite", NO_HOME_WORKSITE_ERROR);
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
 * An open record (regardless of which date it started) always wins, so an
 * overnight shift that's still open reports as `clocked_in` even past
 * midnight. Otherwise falls back to today's (closed) record, if any.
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
    return { status: "clocked_in", record: toAttendanceRecord(openRow) };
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
    return { status: "clocked_out", record: toAttendanceRecord(todayRow) };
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

  return (data ?? []).map(toAttendanceRecord);
}
