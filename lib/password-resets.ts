import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, PermissionDeniedError } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { hashAppPassword, validateAppPassword } from "./employee-credentials";
import { notifyPerson } from "./line";
import { EMPLOYMENT_STATUS_LABELS, getEmployee, type EmploymentStatus } from "./employees";

export { PermissionDeniedError };

/**
 * Forgot-password requests raised from the employee app (emp-api `POST /auth/forgot-password`). HR answers one by
 * setting a temporary app password — the same credential write as `resetEmployeeAppPassword` — which also forces the
 * employee to choose a new password at next login. Reading and resolving need `employees:update`.
 */
export const RESET_STATUSES = ["pending", "completed", "rejected"] as const;
export type ResetStatus = (typeof RESET_STATUSES)[number];
export const RESET_STATUS_LABELS: Record<ResetStatus, string> = { pending: "รอดำเนินการ", completed: "ตั้งรหัสผ่านแล้ว", rejected: "ปฏิเสธ" };

export interface PasswordResetRequest {
  id: string;
  requestNo: number;
  personId: string;
  personName: string;
  phone: string;
  note: string | null;
  status: ResetStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface ResetRow {
  id: string; request_no: number; person_id: string; phone: string; note: string | null;
  status: ResetStatus; decision_note: string | null; decided_at: string | null; created_at: string;
}

const COLUMNS = "id, request_no, person_id, phone, note, status, decision_note, decided_at, created_at";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listPasswordResets(supabase: SupabaseClient, status: ResetStatus | null = "pending"): Promise<PasswordResetRequest[]> {
  await requirePermission(supabase, "employees", "update");
  let query = supabase.from("password_reset_requests").select(COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ResetRow[];
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((row) => row.person_id))];
  const { data: people, error: peopleError } = await createServiceRoleSupabaseClient().from("people").select("id, first_name, last_name").in("id", ids);
  if (peopleError) throw new Error(peopleError.message);
  const names = new Map((people ?? []).map((person) => [person.id, `${person.first_name} ${person.last_name}`.trim()]));
  return rows.map((row) => ({
    id: row.id, requestNo: Number(row.request_no), personId: row.person_id, personName: names.get(row.person_id) ?? "",
    phone: row.phone, note: row.note, status: row.status, decisionNote: row.decision_note, decidedAt: row.decided_at, createdAt: row.created_at,
  }));
}

export async function countPasswordResetsByStatus(supabase: SupabaseClient): Promise<Record<ResetStatus, number>> {
  await requirePermission(supabase, "employees", "update");
  const counts = Object.fromEntries(RESET_STATUSES.map((status) => [status, 0])) as Record<ResetStatus, number>;
  const { data, error } = await supabase.from("password_reset_requests").select("status");
  if (error) throw new Error(error.message);
  for (const row of data ?? []) counts[row.status as ResetStatus] += 1;
  return counts;
}

/** Sets the temporary password and closes the request. The plaintext is returned once so HR can tell the employee. */
export async function completePasswordReset(supabase: SupabaseClient, id: string, temporaryPassword: string): Promise<void> {
  const profile = await requirePermission(supabase, "employees", "update");
  if (!profile) throw new PermissionDeniedError("employees", "update");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอนี้");
  const password = validateAppPassword(temporaryPassword);
  const passwordHash = await hashAppPassword(password);
  const admin = createServiceRoleSupabaseClient();
  const now = new Date().toISOString();
  // Claim the request first so two admins cannot both reset; only a pending request can be completed.
  const { data: request, error } = await admin.from("password_reset_requests")
    .update({ status: "completed", decided_by: profile.id, decided_at: now, updated_at: now })
    .eq("id", id).eq("status", "pending").select("person_id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!request) throw new Error("คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");
  const { error: updateError } = await admin.from("people")
    .update({ app_password_hash: passwordHash, app_must_change_password: true, updated_at: now })
    .eq("id", request.person_id);
  if (updateError) {
    await admin.from("password_reset_requests").update({ status: "pending", decided_by: null, decided_at: null, updated_at: now }).eq("id", id);
    throw new Error(updateError.message);
  }
  // The password itself is never sent over LINE; HR gives it to the employee directly.
  void notifyPerson(request.person_id, "ฝ่ายทรัพยากรบุคคลได้รีเซ็ตรหัสผ่านแอปพลิเคชันของท่านแล้ว กรุณาติดต่อขอรับรหัสผ่านชั่วคราว และเปลี่ยนรหัสผ่านใหม่หลังเข้าสู่ระบบ");
}

export async function rejectPasswordReset(supabase: SupabaseClient, id: string, note: string | null): Promise<void> {
  const profile = await requirePermission(supabase, "employees", "update");
  if (!profile) throw new PermissionDeniedError("employees", "update");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอนี้");
  const decisionNote = (note ?? "").trim();
  if (decisionNote.length > 500) throw new Error("หมายเหตุยาวเกิน 500 ตัวอักษร");
  const now = new Date().toISOString();
  const { data, error } = await createServiceRoleSupabaseClient().from("password_reset_requests")
    .update({ status: "rejected", decision_note: decisionNote || null, decided_by: profile.id, decided_at: now, updated_at: now })
    .eq("id", id).eq("status", "pending").select("id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");
}

/** What HR needs to recognise the person behind a request. Deliberately no address, birth date or ID document. */
export interface RequesterProfile {
  personId: string;
  name: string;
  nickname: string | null;
  employeeCode: string;
  position: string;
  departmentName: string | null;
  status: EmploymentStatus;
  statusLabel: string;
  startDate: string | null;
  phone: string | null;
  email: string | null;
  appUsername: string | null;
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
}

export interface RequesterLookup {
  /** The phone the request was made with — the app login username. */
  phone: string;
  /** Null when nobody has this phone. */
  profile: RequesterProfile | null;
  /** Which stored phone matched. */
  matchedBy: "app_username" | "personal_phone" | null;
  /** False when the phone now belongs to someone other than the person the request was attached to. */
  matchesRequest: boolean;
}

/**
 * Finds the Employee behind a request by its phone number: the app login username first, then the personal phone.
 * Requires `employees:read` (the lookup runs as the signed-in Admin, so row-level security applies too).
 */
export async function lookupRequesterByPhone(supabase: SupabaseClient, id: string): Promise<RequesterLookup> {
  await requirePermission(supabase, "employees", "read");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอนี้");
  const { data: request, error } = await supabase.from("password_reset_requests").select("person_id, phone").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!request) throw new Error("ไม่พบคำขอนี้");

  const phone = request.phone as string;
  let matchedBy: RequesterLookup["matchedBy"] = null;
  let personId: string | null = null;
  for (const column of ["app_username", "personal_phone"] as const) {
    const { data, error: findError } = await supabase.from("people").select("id").eq(column, phone).is("anonymized_at", null).limit(1).maybeSingle();
    if (findError) throw new Error(findError.message);
    if (data) { personId = data.id as string; matchedBy = column; break; }
  }
  if (!personId) return { phone, profile: null, matchedBy: null, matchesRequest: false };

  const employee = await getEmployee(supabase, personId);
  if (!employee) return { phone, profile: null, matchedBy: null, matchesRequest: false };
  return {
    phone, matchedBy, matchesRequest: personId === request.person_id,
    profile: {
      personId, name: employee.name, nickname: employee.nickname, employeeCode: employee.employeeCode, position: employee.position,
      departmentName: employee.departmentName, status: employee.status, statusLabel: EMPLOYMENT_STATUS_LABELS[employee.status],
      startDate: employee.startDate, phone: employee.phone, email: employee.email, appUsername: employee.appUsername,
      emergencyContactName: employee.emergencyContactName, emergencyContactRelationship: employee.emergencyContactRelationship,
      emergencyContactPhone: employee.emergencyContactPhone,
    },
  };
}
