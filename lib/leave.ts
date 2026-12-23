import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { uploadLeaveAttachment } from "./leave-attachments";
import { refreshBalances } from "./leave-balances";
import { bangkokToday, countLeaveDays, leaveYearOf, type DayPart } from "./leave-quota";
import { holidayDates } from "./holidays";
import { notifyPerson } from "./line";

/** Signed URLs are only ever handed to the Employee who submitted the request, generated fresh per read. */
const ATTACHMENT_URL_TTL_SECONDS = 60 * 60;

async function signedAttachmentUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.storage
    .from("leave-attachments")
    .createSignedUrl(path, ATTACHMENT_URL_TTL_SECONDS);
  if (error || !data) {
    throw new Error(error?.message ?? "ไม่สามารถสร้างลิงก์ไฟล์แนบได้");
  }
  return data.signedUrl;
}

export { PermissionDeniedError } from "./permissions";

/**
 * Leave (CONTEXT.md-to-be: Leave Type, Leave Balance, Leave Request; emp-app
 * spec ticket 05). Employee-side functions always use the service-role
 * client, keyed by a `person_id` that came from a verified Employee App
 * Access Token — Employees have no `auth.users` row to evaluate RLS
 * against (ADR-0004), same posture as lib/attendance.ts. Admin-side
 * functions use the two-layer `requireCan` + RLS pattern from
 * lib/worksites.ts, on the new `leave` permission-matrix resource.
 *
 * Approving a request is the one place balance and request state must move
 * together atomically — done in the `decide_leave_request` Postgres
 * function (business rule lives in a transactional function), not read-then-write here.
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "leave", action);
}

export type LeaveRequestStatus = "pending" | "approved" | "rejected" | "cancelled";
export type LeaveDecision = "approved" | "rejected";

/** Same shape as `AttendanceError`/`EmployeeAuthError`: a typed `.code` union. */
export class LeaveError extends Error {
  constructor(
    public readonly code: "insufficient_balance" | "not_pending" | "cross_year" | "invalid_dates" | "no_working_days",
    message: string
  ) {
    super(message);
    this.name = "LeaveError";
  }
}

const INSUFFICIENT_BALANCE_ERROR = "โควตาวันลาคงเหลือไม่เพียงพอ";
const NOT_PENDING_ERROR = "คำขอลานี้ถูกดำเนินการไปแล้ว ไม่สามารถยกเลิกหรือเปลี่ยนแปลงได้";

export interface LeaveType {
  id: string;
  name: string;
}

export interface LeaveBalance {
  leaveTypeId: string;
  leaveTypeName: string;
  remainingDays: number;
}

export interface LeaveRequest {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  dayPart: DayPart;
  /** Days this request costs; `null` for a pending request with no working day in it. */
  days: number | null;
  reason: string;
  /** A signed, time-limited URL (leave-attachments is a private bucket), not a raw storage path — regenerated on every read. */
  attachmentUrl: string | null;
  status: LeaveRequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface LeaveRequestRow {
  id: string;
  start_date: string;
  end_date: string;
  day_part: DayPart;
  days: number | string | null;
  reason: string;
  attachment_path: string | null;
  status: LeaveRequestStatus;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  leave_type_id: string;
  leave_types: { name: string } | { name: string }[] | null;
}

const LEAVE_REQUEST_COLUMNS = `
  id, start_date, end_date, day_part, days, reason, attachment_path, status, decision_note,
  decided_at, created_at, leave_type_id, leave_types ( name )
`;

async function toLeaveRequest(row: LeaveRequestRow): Promise<LeaveRequest> {
  const leaveType = Array.isArray(row.leave_types) ? row.leave_types[0] : row.leave_types;
  return {
    id: row.id,
    leaveTypeId: row.leave_type_id,
    leaveTypeName: leaveType?.name ?? "",
    startDate: row.start_date,
    endDate: row.end_date,
    dayPart: row.day_part,
    days: row.days === null ? null : Number(row.days),
    reason: row.reason,
    attachmentUrl: await signedAttachmentUrl(row.attachment_path),
    status: row.status,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
  };
}

// ---- Employee side ----

/** Every active Leave Type an Employee can choose from. */
export async function listLeaveTypes(): Promise<LeaveType[]> {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("leave_types")
    .select("id, name")
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

/** An Employee's remaining days this year per Leave Type they have a balance row for. */
export async function getBalance(personId: string): Promise<LeaveBalance[]> {
  const year = Number(bangkokToday().slice(0, 4));
  await refreshBalances(year, [personId]);
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("leave_balances")
    .select("remaining_days, leave_type_id, leave_types ( name )")
    .eq("person_id", personId)
    .eq("year", year);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => {
    const leaveType = Array.isArray(row.leave_types) ? row.leave_types[0] : row.leave_types;
    return {
      leaveTypeId: row.leave_type_id,
      leaveTypeName: leaveType?.name ?? "",
      remainingDays: row.remaining_days,
    };
  });
}

export interface SubmitLeaveRequestInput {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  /** Morning or afternoon only; allowed on a single date. Defaults to the full day. */
  dayPart?: DayPart;
  reason: string;
  attachmentFile?: File | null;
}

/**
 * Submits a Leave Request, hard-blocked at submission time if it exceeds
 * the Employee's current remaining balance for that Leave Type. This is a
 * read-then-check, not atomic with the insert — the authoritative,
 * race-safe check is `decide_leave_request`'s at approval time, since
 * balance can only ever be consumed there, never here.
 *
 * The balance check runs before the attachment upload (not after), so a
 * rejected-for-balance submission never leaves an orphaned file in
 * Storage with no request row pointing at it.
 */
export async function submitRequest(
  personId: string,
  input: SubmitLeaveRequestInput
): Promise<LeaveRequest> {
  const admin = createServiceRoleSupabaseClient();

  for (const date of [input.startDate, input.endDate]) {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new LeaveError("invalid_dates", "วันที่ลาไม่ถูกต้อง");
    }
  }
  if (input.endDate < input.startDate) throw new LeaveError("invalid_dates", "วันสิ้นสุดต้องไม่ก่อนวันเริ่มลา");

  let year: number;
  try {
    year = leaveYearOf(input.startDate, input.endDate);
  } catch (err) {
    throw new LeaveError("cross_year", (err as Error).message);
  }
  await refreshBalances(year, [personId]);

  const { data: balanceRow, error: balanceError } = await admin
    .from("leave_balances")
    .select("remaining_days")
    .eq("person_id", personId)
    .eq("leave_type_id", input.leaveTypeId)
    .eq("year", year)
    .maybeSingle();

  if (balanceError) {
    throw new Error(balanceError.message);
  }

  const dayPart = input.dayPart ?? "full";
  if (dayPart !== "full" && input.startDate !== input.endDate) {
    throw new LeaveError("invalid_dates", "ลาครึ่งวันเลือกได้เฉพาะการลาวันเดียว");
  }
  const days = countLeaveDays(input.startDate, input.endDate, dayPart, await holidayDates(input.startDate, input.endDate));
  if (days === 0) throw new LeaveError("no_working_days", "ช่วงที่เลือกเป็นวันหยุดทั้งหมด ไม่ต้องยื่นลา");
  if (!balanceRow || balanceRow.remaining_days < days) {
    throw new LeaveError("insufficient_balance", INSUFFICIENT_BALANCE_ERROR);
  }

  const attachmentPath = input.attachmentFile
    ? await uploadLeaveAttachment(personId, input.attachmentFile)
    : null;

  const { data, error } = await admin
    .from("leave_requests")
    .insert({
      person_id: personId,
      leave_type_id: input.leaveTypeId,
      start_date: input.startDate,
      end_date: input.endDate,
      day_part: dayPart,
      days,
      reason: input.reason,
      attachment_path: attachmentPath,
    })
    .select(LEAVE_REQUEST_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่สามารถส่งคำขอลาได้");
  }

  return toLeaveRequest(data);
}

/** Cancels a Request the Employee owns, only while it's still `pending`. */
export async function cancelRequest(personId: string, requestId: string): Promise<LeaveRequest> {
  const admin = createServiceRoleSupabaseClient();

  const { data, error } = await admin
    .from("leave_requests")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", requestId)
    .eq("person_id", personId)
    .eq("status", "pending")
    .select(LEAVE_REQUEST_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new LeaveError("not_pending", NOT_PENDING_ERROR);
  }

  return toLeaveRequest(data);
}

/** All of an Employee's own Leave Requests, most recent first. */
export async function listRequests(personId: string): Promise<LeaveRequest[]> {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("leave_requests")
    .select(LEAVE_REQUEST_COLUMNS)
    .eq("person_id", personId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return Promise.all((data ?? []).map(toLeaveRequest));
}

// ---- Admin side ----

export interface AdminLeaveRequest extends LeaveRequest {
  personId: string;
  personName: string;
}

/** Every Pending Leave Request across all Employees. Requires `leave:read`. */
export async function listPendingRequests(supabase: SupabaseClient): Promise<AdminLeaveRequest[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("leave_requests")
    .select(`${LEAVE_REQUEST_COLUMNS}, person_id, people ( first_name, last_name )`)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return Promise.all((data ?? []).map(async (row) => {
    const person = Array.isArray(row.people) ? row.people[0] : row.people;
    return {
      ...(await toLeaveRequest(row as unknown as LeaveRequestRow)),
      personId: row.person_id,
      personName: person ? `${person.first_name} ${person.last_name}` : "",
    };
  }));
}

/**
 * Approves or rejects a Pending Leave Request. Requires `leave:update`.
 * On approval, atomically deducts the requested day count from the
 * matching Leave Balance via `decide_leave_request` — throws
 * `insufficient_balance` if the balance can no longer cover it (it may
 * have changed since submission) rather than letting it go negative, and
 * `not_pending` if the request was already decided.
 */
export async function decide(
  supabase: SupabaseClient,
  requestId: string,
  decision: LeaveDecision,
  note: string | null
): Promise<LeaveRequest> {
  await requireCan(supabase, "update");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const serviceRole = createServiceRoleSupabaseClient();

  // The year's row must exist and be up to date before the function deducts from it.
  if (decision === "approved") {
    const pending = await serviceRole.from("leave_requests").select("person_id, start_date").eq("id", requestId).maybeSingle();
    if (pending.error) throw new Error(pending.error.message);
    if (pending.data) {
      await refreshBalances(Number(pending.data.start_date.slice(0, 4)), [pending.data.person_id]);
    }
  }

  const { data, error } = await serviceRole.rpc("decide_leave_request", {
    p_request_id: requestId,
    p_decision: decision,
    p_decided_by: user.id,
    p_note: note,
  });

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("insufficient leave balance")) {
      throw new LeaveError("insufficient_balance", INSUFFICIENT_BALANCE_ERROR);
    }
    if (message.includes("not pending")) {
      throw new LeaveError("not_pending", NOT_PENDING_ERROR);
    }
    throw new Error(error.message);
  }

  const row = Array.isArray(data) ? data[0] : data;
  const request = await toLeaveRequest(row as LeaveRequestRow);
  const personId = (row as { person_id?: string }).person_id;
  if (personId) {
    void notifyPerson(
      personId,
      `${decision === "approved" ? "คำขอลาของท่านได้รับการอนุมัติแล้ว" : "คำขอลาของท่านไม่ได้รับการอนุมัติ"}\n${request.leaveTypeName} ${request.startDate}${request.endDate !== request.startDate ? ` ถึง ${request.endDate}` : ""}${request.dayPart === "full" ? "" : request.dayPart === "am" ? " (ครึ่งเช้า)" : " (ครึ่งบ่าย)"}${note ? `\nหมายเหตุ: ${note}` : ""}`,
    );
  }
  return request;
}
