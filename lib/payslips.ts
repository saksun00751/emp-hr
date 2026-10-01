import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { uploadPayslipFile } from "./payslip-storage";
import { pushMessages, type PushResult } from "./line";
import {
  PAYSLIP_LINK_TTL_SECONDS,
  buildPayslipMessages,
  normalizePayPeriod,
  payPeriodLabel,
  type PayslipFileType,
  type PayslipStatus,
} from "./payslip-send";

export { PermissionDeniedError } from "./permissions";

/**
 * Payslips (CONTEXT.md-to-be: Payslip; emp-app spec ticket 06). Read-only
 * for Employees — no payroll calculation happens in this system, only
 * file storage/retrieval. Employee-side functions use the service-role
 * client, keyed by a `person_id` that came from a verified Employee App
 * Access Token, same posture as lib/attendance.ts/lib/leave.ts. Admin-side
 * functions reuse the existing `employees` permission resource rather than
 * introducing a new one (read to view, update to upload/delete/send).
 *
 * Uploading does NOT notify the employee: the admin attaches files for a
 * whole month first, then sends them in one go (`sendOne` per employee,
 * see app/admin/payslips).
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "employees", action);
}

export interface Payslip {
  id: string;
  payPeriod: string;
  createdAt: string;
  fileType: PayslipFileType;
}

const PAYSLIP_COLUMNS = "id, pay_period, created_at, file_type";

function toPayslip(row: { id: string; pay_period: string; created_at: string; file_type: string }): Payslip {
  return {
    id: row.id,
    payPeriod: row.pay_period,
    createdAt: row.created_at,
    fileType: row.file_type as PayslipFileType,
  };
}

/** Every Payslip belonging to the given Employee, most recent pay period first. */
export async function listForEmployee(personId: string): Promise<Payslip[]> {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .select(PAYSLIP_COLUMNS)
    .eq("person_id", personId)
    .order("pay_period", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map(toPayslip);
}

/**
 * A signed, time-limited download URL — only ever for a Payslip belonging
 * to `personId` (never trusted from the request; always the verified
 * token's subject). Returns `null` if the Payslip doesn't exist or belongs
 * to someone else, so callers can 404 without leaking which case it was.
 */
export async function getDownloadUrl(personId: string, payslipId: string): Promise<string | null> {
  const admin = createServiceRoleSupabaseClient();
  const { data: payslip, error } = await admin
    .from("payslips")
    .select("file_path")
    .eq("id", payslipId)
    .eq("person_id", personId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!payslip) {
    return null;
  }

  const { data, error: signError } = await admin.storage
    .from("payslips")
    .createSignedUrl(payslip.file_path, 60 * 60);

  if (signError || !data) {
    throw new Error(signError?.message ?? "ไม่สามารถสร้างลิงก์ดาวน์โหลดได้");
  }

  return data.signedUrl;
}

/**
 * Admin uploads (or re-uploads, replacing the file) a Payslip file (PDF or
 * JPG/PNG) for a given Employee and pay period. Replacing clears the sent
 * status so the new file gets sent. Requires `employees:update`.
 */
export async function upload(
  supabase: SupabaseClient,
  personId: string,
  payPeriod: string,
  file: File
): Promise<Payslip> {
  await requireCan(supabase, "update");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const admin = createServiceRoleSupabaseClient();

  // Looked up before uploading the new file (not after), to keep the
  // window in which a concurrent re-upload could read the same "existing"
  // value as small as possible. A true simultaneous double-upload can
  // still orphan one file in Storage (a leftover unreferenced blob, not a
  // data-integrity problem — the row always ends up pointing at a valid
  // file) rather than a repo-documented risk worth a transactional RPC for.
  const { data: existing } = await admin
    .from("payslips")
    .select("file_path")
    .eq("person_id", personId)
    .eq("pay_period", payPeriod)
    .maybeSingle();

  const stored = await uploadPayslipFile(personId, payPeriod, file);

  const { data, error } = await admin
    .from("payslips")
    .upsert(
      {
        person_id: personId,
        pay_period: payPeriod,
        file_path: stored.path,
        file_type: stored.fileType,
        file_mime: stored.mime,
        file_name: stored.name,
        sent_at: null,
        send_error: null,
        uploaded_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "person_id,pay_period" }
    )
    .select(PAYSLIP_COLUMNS)
    .single();

  if (error || !data) {
    await admin.storage.from("payslips").remove([stored.path]);
    throw new Error(error?.message ?? "ไม่สามารถอัปโหลดสลิปเงินเดือนได้");
  }

  if (existing && existing.file_path !== stored.path) {
    await admin.storage.from("payslips").remove([existing.file_path]);
  }

  return toPayslip(data);
}

// ---------------------------------------------------------------- bulk send

export interface PeriodRow {
  personId: string;
  employeeCode: string;
  name: string;
  departmentName: string | null;
  /** Linked to LINE and has notifications on, i.e. a push can reach them. */
  lineLinked: boolean;
  lineNotifyEnabled: boolean;
  payslip: PayslipStatus | null;
}

/** Employees that still work here: probation and active (not suspended or terminated). */
const ACTIVE_STATUSES = ["probation", "active"];

interface EmploymentListRow {
  person_id: string;
  employee_code: string;
  departments: { name: string } | null;
  people: { prefix: string | null; first_name: string; last_name: string } | null;
}

/** Every active employee with their payslip (if any) for the month and their LINE status. Requires `employees:read`. */
export async function listForPeriod(supabase: SupabaseClient, payPeriod: string): Promise<PeriodRow[]> {
  await requireCan(supabase, "read");
  const period = normalizePayPeriod(payPeriod);

  const { data: employments, error } = await supabase
    .from("employments")
    .select("person_id, employee_code, departments ( name ), people ( prefix, first_name, last_name )")
    .in("status", ACTIVE_STATUSES)
    .order("employee_code", { ascending: true });
  if (error) throw new Error(error.message);

  const admin = createServiceRoleSupabaseClient();
  const [{ data: payslips, error: payslipError }, { data: links, error: linkError }] = await Promise.all([
    admin.from("payslips").select("id, person_id, file_type, file_name, sent_at, send_error").eq("pay_period", period),
    admin.from("line_links").select("person_id, notify_enabled"),
  ]);
  if (payslipError) throw new Error(payslipError.message);
  if (linkError) throw new Error(linkError.message);

  const payslipByPerson = new Map((payslips ?? []).map((row) => [row.person_id as string, row]));
  const linkByPerson = new Map((links ?? []).map((row) => [row.person_id as string, row]));

  const seen = new Set<string>();
  const rows: PeriodRow[] = [];
  for (const employment of (employments ?? []) as unknown as EmploymentListRow[]) {
    // A person can hold more than one employment; list them once.
    if (seen.has(employment.person_id)) continue;
    seen.add(employment.person_id);
    const person = employment.people;
    const payslip = payslipByPerson.get(employment.person_id);
    const link = linkByPerson.get(employment.person_id);
    rows.push({
      personId: employment.person_id,
      employeeCode: employment.employee_code,
      name: [person?.prefix, person?.first_name, person?.last_name].filter(Boolean).join(" "),
      departmentName: employment.departments?.name ?? null,
      lineLinked: link !== undefined,
      lineNotifyEnabled: link?.notify_enabled ?? true,
      payslip: payslip
        ? {
            id: payslip.id,
            fileType: payslip.file_type as PayslipFileType,
            fileName: payslip.file_name,
            sentAt: payslip.sent_at,
            sendError: payslip.send_error,
          }
        : null,
    });
  }
  return rows;
}

/** Removes an employee's payslip for the month (row and stored file). Requires `employees:update`. */
export async function deleteFor(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<void> {
  await requireCan(supabase, "update");
  const period = normalizePayPeriod(payPeriod);
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .delete()
    .eq("person_id", personId)
    .eq("pay_period", period)
    .select("file_path")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) await admin.storage.from("payslips").remove([data.file_path]);
}

/** A short-lived URL for an admin to open the attached file. Requires `employees:read`. */
export async function getPreviewUrl(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<string | null> {
  await requireCan(supabase, "read");
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .select("file_path")
    .eq("person_id", personId)
    .eq("pay_period", normalizePayPeriod(payPeriod))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { data: signed, error: signError } = await admin.storage.from("payslips").createSignedUrl(data.file_path, 60 * 60);
  if (signError || !signed) throw new Error(signError?.message ?? "ไม่สามารถสร้างลิงก์ดูไฟล์ได้");
  return signed.signedUrl;
}

/**
 * Sends one employee's payslip for the month over LINE and records the outcome on the row
 * (`sent_at` on success, `send_error` otherwise). Never throws for LINE problems — the bulk loop
 * must keep going. Requires `employees:update`.
 */
export async function sendOne(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<PushResult> {
  await requireCan(supabase, "update");
  const period = normalizePayPeriod(payPeriod);
  const admin = createServiceRoleSupabaseClient();

  const { data: payslip, error } = await admin
    .from("payslips")
    .select("id, file_path, file_type")
    .eq("person_id", personId)
    .eq("pay_period", period)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!payslip) return { status: "failed", reason: "ยังไม่ได้แนบไฟล์สลิปเงินเดือน" };

  const { data: signed, error: signError } = await admin.storage
    .from("payslips")
    .createSignedUrl(payslip.file_path, PAYSLIP_LINK_TTL_SECONDS);
  const result: PushResult =
    signError || !signed
      ? { status: "failed", reason: "สร้างลิงก์ไฟล์สลิปไม่สำเร็จ" }
      : await pushMessages(personId, buildPayslipMessages(payslip.file_type as PayslipFileType, payPeriodLabel(period), signed.signedUrl));

  const { error: updateError } = await admin
    .from("payslips")
    .update(
      result.status === "sent"
        ? { sent_at: new Date().toISOString(), send_error: null }
        : { sent_at: null, send_error: result.reason }
    )
    .eq("id", payslip.id);
  if (updateError) throw new Error(updateError.message);

  return result;
}
