import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_SHIFT_HOURS, bangkokLocalToIso, isoToBangkokLocal } from "./attendance-admin";
import { bangkokDate } from "./attendance-geo";
import { signedPhotoUrls } from "./attendance-photos";
import { notifyPerson } from "./line";
import { PermissionDeniedError, requirePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError };

/**
 * Backdated clock-in requests (ขอลงเวลางานย้อนหลัง). The Employee App submits the day, the Worksite, a photo and
 * a reason (emp-api `POST /attendance/corrections`); an Admin reviews it here and — on approval — chooses BOTH the
 * clock-in and the clock-out time. `decide_attendance_correction` validates the times and creates the closed
 * attendance record in the same transaction. Gated by the `attendance_corrections` permission resource.
 */

export const CORRECTION_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];
export type CorrectionDecision = "approved" | "rejected";
/** `clock_in`: the day has no record, the Admin picks both times. `clock_out`: the day's open record is closed. */
export type CorrectionKind = "clock_in" | "clock_out";
export const CORRECTION_KIND_LABELS: Record<CorrectionKind, string> = { clock_in: "ขอเข้างาน", clock_out: "ขอเลิกงาน" };
export const CORRECTION_STATUS_LABELS: Record<CorrectionStatus, string> = {
  pending: "รออนุมัติ", approved: "อนุมัติแล้ว", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิก",
};

/** The Admin's chosen times, Bangkok local `YYYY-MM-DDTHH:mm` (a `datetime-local` value). A clock-out request has no clock-in. */
export interface ApprovalTimes { clockIn: string; clockOut: string }

/** Suggested starting times for the approval form: a normal 08:00–17:00 day on the requested date. Pure. */
export function defaultApprovalTimes(workDate: string): ApprovalTimes {
  return { clockIn: `${workDate}T08:00`, clockOut: `${workDate}T17:00` };
}

/**
 * Validates the Admin's times against the requested day and returns ISO instants. Pure — unit-tested; the same
 * rules are enforced again by `decide_attendance_correction` (this gives friendly messages first).
 */
export function validateApprovalTimes(workDate: string, input: ApprovalTimes, now: Date = new Date()) {
  const clockInAt = bangkokLocalToIso(input.clockIn);
  const clockOutAt = bangkokLocalToIso(input.clockOut);
  if (bangkokDate(new Date(clockInAt)) !== workDate) throw new Error(`เวลาเข้างานต้องอยู่ในวันที่ ${workDate} ตามที่พนักงานขอ`);
  if (Date.parse(clockOutAt) <= Date.parse(clockInAt)) throw new Error("เวลาเลิกงานต้องหลังเวลาเข้างาน");
  if (Date.parse(clockOutAt) - Date.parse(clockInAt) > MAX_SHIFT_HOURS * 3_600_000) throw new Error(`ช่วงเวลาทำงานต้องไม่เกิน ${MAX_SHIFT_HOURS} ชั่วโมง`);
  if (Date.parse(clockInAt) > now.getTime() || Date.parse(clockOutAt) > now.getTime()) throw new Error("เวลาต้องไม่อยู่ในอนาคต");
  return { clockInAt, clockOutAt };
}

/**
 * Clock-out requests: the clock-out time must fall after the open record's clock-in (not later than the maximum
 * shift, not in the future). Pure — the same rules are enforced again by `decide_attendance_correction`.
 */
export function validateClockOutTime(openClockInAt: string, clockOut: string, now: Date = new Date()): string {
  const clockOutAt = bangkokLocalToIso(clockOut);
  if (Date.parse(clockOutAt) <= Date.parse(openClockInAt)) throw new Error("เวลาเลิกงานต้องหลังเวลาเข้างานที่บันทึกไว้");
  if (Date.parse(clockOutAt) - Date.parse(openClockInAt) > MAX_SHIFT_HOURS * 3_600_000) throw new Error(`ช่วงเวลาทำงานต้องไม่เกิน ${MAX_SHIFT_HOURS} ชั่วโมง`);
  if (Date.parse(clockOutAt) > now.getTime()) throw new Error("เวลาต้องไม่อยู่ในอนาคต");
  return clockOutAt;
}

/** Maps a `decide_attendance_correction` exception to a Thai message; null when it is not one of ours. Pure. */
export function decideErrorMessage(message: string): string | null {
  const m = message.toLowerCase();
  if (m.includes("not found")) return "ไม่พบคำขอนี้";
  if (m.includes("is not pending")) return "คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า";
  if (m.includes("no open attendance")) return "ไม่พบบันทึกเข้างานที่ยังไม่เลิกงานของวันนั้น (อาจมีการลงเวลาเลิกงานไปแล้ว) กรุณาไม่อนุมัติหรือรีเฟรชหน้า";
  if (m.includes("existing clock-in")) return "เวลาเลิกงานต้องหลังเวลาเข้างานที่บันทึกไว้";
  if (m.includes("overlaps existing attendance")) return "ช่วงเวลานี้ซ้อนกับบันทึกเวลาเดิมของพนักงาน กรุณาเลือกเวลาใหม่";
  if (m.includes("requested date")) return "เวลาเข้างานต้องอยู่ในวันที่พนักงานขอ";
  if (m.includes("after clock-in")) return "เวลาเลิกงานต้องหลังเวลาเข้างาน";
  if (m.includes("shift too long")) return `ช่วงเวลาทำงานต้องไม่เกิน ${MAX_SHIFT_HOURS} ชั่วโมง`;
  if (m.includes("future")) return "เวลาต้องไม่อยู่ในอนาคต";
  return null;
}

export interface SameDayRecord { clockInAt: string; clockOutAt: string | null }
export interface AdminCorrectionRequest {
  id: string;
  requestNo: number;
  personId: string;
  personName: string;
  workDate: string;
  kind: CorrectionKind;
  worksiteName: string;
  /** Short-lived signed URL of the Employee's photo (private bucket); null if it cannot be signed. */
  photoUrl: string | null;
  reason: string;
  status: CorrectionStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  approvedClockInAt: string | null;
  approvedClockOutAt: string | null;
  createdAt: string;
  /** The Employee's existing attendance on that day, so the Admin avoids overlapping times. */
  sameDayRecords: SameDayRecord[];
}

interface CorrectionRow {
  id: string; request_no: number; person_id: string; worksite_id: string; work_date: string; kind: CorrectionKind; photo_path: string;
  reason: string; status: CorrectionStatus; decision_note: string | null; decided_at: string | null;
  approved_clock_in_at: string | null; approved_clock_out_at: string | null; created_at: string;
}

const COLUMNS = "id, request_no, person_id, worksite_id, work_date, kind, photo_path, reason, status, decision_note, decided_at, approved_clock_in_at, approved_clock_out_at, created_at";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listAllCorrections(supabase: SupabaseClient, status: CorrectionStatus | null = "pending"): Promise<AdminCorrectionRequest[]> {
  await requirePermission(supabase, "attendance_corrections", "read");
  let query = supabase.from("attendance_correction_requests").select(COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as CorrectionRow[];
  if (!rows.length) return [];

  // Names, site names and same-day records belong to requests the caller may already see; read them with the service
  // role because an approver need not hold employees/worksites grants.
  const admin = createServiceRoleSupabaseClient();
  const personIds = [...new Set(rows.map((r) => r.person_id))];
  const siteIds = [...new Set(rows.map((r) => r.worksite_id))];
  const dates = [...new Set(rows.map((r) => r.work_date))];
  const [people, sites, records, photos] = await Promise.all([
    admin.from("people").select("id, first_name, last_name").in("id", personIds),
    admin.from("worksites").select("id, name").in("id", siteIds),
    admin.from("attendance_records").select("person_id, work_date, clock_in_at, clock_out_at").in("person_id", personIds).in("work_date", dates),
    signedPhotoUrls(rows.map((r) => r.photo_path)).catch(() => new Map<string, string>()),
  ]);
  for (const result of [people, sites, records]) if (result.error) throw new Error(result.error.message);
  const names = new Map((people.data ?? []).map((p) => [p.id as string, `${p.first_name} ${p.last_name}`.trim()]));
  const siteNames = new Map((sites.data ?? []).map((s) => [s.id as string, s.name as string]));

  return rows.map((row) => ({
    id: row.id,
    requestNo: Number(row.request_no),
    personId: row.person_id,
    personName: names.get(row.person_id) ?? "",
    workDate: row.work_date,
    kind: row.kind,
    worksiteName: siteNames.get(row.worksite_id) ?? "",
    photoUrl: photos.get(row.photo_path) ?? null,
    reason: row.reason,
    status: row.status,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    approvedClockInAt: row.approved_clock_in_at,
    approvedClockOutAt: row.approved_clock_out_at,
    createdAt: row.created_at,
    sameDayRecords: (records.data ?? [])
      .filter((r) => r.person_id === row.person_id && r.work_date === row.work_date)
      .map((r) => ({ clockInAt: r.clock_in_at as string, clockOutAt: (r.clock_out_at as string | null) ?? null })),
  }));
}

export async function countCorrectionsByStatus(supabase: SupabaseClient): Promise<Record<CorrectionStatus, number>> {
  await requirePermission(supabase, "attendance_corrections", "read");
  const counts = Object.fromEntries(CORRECTION_STATUSES.map((s) => [s, 0])) as Record<CorrectionStatus, number>;
  const { data, error } = await supabase.from("attendance_correction_requests").select("status");
  if (error) throw new Error(error.message);
  for (const row of data ?? []) counts[row.status as CorrectionStatus] += 1;
  return counts;
}

/** `HH:mm` of an instant in Bangkok time. */
function clock(iso: string): string { return isoToBangkokLocal(iso).slice(11); }

/**
 * Approves (with the Admin's chosen times) or rejects (with a reason) a Pending request. Requires
 * `attendance_corrections:update`. The Employee is told through LINE, and sees the result in the app.
 */
export async function decideCorrection(
  supabase: SupabaseClient,
  id: string,
  decision: CorrectionDecision,
  note: string | null,
  times: ApprovalTimes | null,
): Promise<void> {
  const profile = await requirePermission(supabase, "attendance_corrections", "update");
  if (!profile) throw new PermissionDeniedError("attendance_corrections", "update");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอนี้");
  if (decision !== "approved" && decision !== "rejected") throw new Error("ผลการพิจารณาไม่ถูกต้อง");
  const decisionNote = (note ?? "").trim();
  if (decisionNote.length > 500) throw new Error("หมายเหตุยาวเกิน 500 ตัวอักษร");
  if (decision === "rejected" && !decisionNote) throw new Error("กรุณาระบุเหตุผลที่ไม่อนุมัติ");

  const admin = createServiceRoleSupabaseClient();
  const { data: request, error: readError } = await admin
    .from("attendance_correction_requests").select("person_id, work_date, kind, status").eq("id", id).maybeSingle();
  if (readError) throw new Error(readError.message);
  if (!request) throw new Error("ไม่พบคำขอนี้");
  if (request.status !== "pending") throw new Error("คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");

  let clockInAt: string | null = null;
  let clockOutAt: string | null = null;
  if (decision === "approved") {
    if (request.kind === "clock_out") {
      if (!times?.clockOut) throw new Error("กรุณาเลือกเวลาเลิกงาน");
      const { data: open, error: openError } = await admin.from("attendance_records").select("clock_in_at")
        .eq("person_id", request.person_id).eq("work_date", request.work_date).is("clock_out_at", null)
        .order("clock_in_at", { ascending: false }).limit(1).maybeSingle();
      if (openError) throw new Error(openError.message);
      if (!open) throw new Error(decideErrorMessage("no open attendance to close") as string);
      clockOutAt = validateClockOutTime(open.clock_in_at as string, times.clockOut);
    } else {
      if (!times) throw new Error("กรุณาเลือกเวลาเข้างานและเวลาเลิกงาน");
      ({ clockInAt, clockOutAt } = validateApprovalTimes(request.work_date as string, times));
    }
  }

  const { error } = await admin.rpc("decide_attendance_correction", {
    p_request_id: id, p_decision: decision, p_decided_by: profile.id, p_note: decisionNote || null,
    p_clock_in_at: clockInAt, p_clock_out_at: clockOutAt,
  });
  if (error) throw new Error(decideErrorMessage(error.message) ?? error.message);

  const day = request.work_date as string;
  void notifyPerson(
    request.person_id as string,
    decision === "approved" && clockOutAt
      ? `คำขอบันทึกเวลาย้อนหลัง วันที่ ${day} ได้รับการอนุมัติแล้ว\n${clockInAt ? `เวลาเข้างาน ${clock(clockInAt)} น. · ` : ""}เวลาออกงาน ${clock(clockOutAt)} น.${decisionNote ? `\nหมายเหตุ: ${decisionNote}` : ""}`
      : `คำขอบันทึกเวลาย้อนหลัง วันที่ ${day} ไม่ได้รับการอนุมัติ\nเหตุผล: ${decisionNote}`,
  );
}
