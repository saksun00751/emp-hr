import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { uploadPayslipFile } from "./payslip-storage";
import { notifyPerson } from "./line";

export { PermissionDeniedError } from "./permissions";

/**
 * Payslips (CONTEXT.md-to-be: Payslip; emp-app spec ticket 06). Read-only
 * for Employees — no payroll calculation happens in this system, only
 * PDF storage/retrieval. Employee-side functions use the service-role
 * client, keyed by a `person_id` that came from a verified Employee App
 * Access Token, same posture as lib/attendance.ts/lib/leave.ts. Admin-side
 * `upload` reuses the existing `employees` permission resource rather than
 * introducing a new one — Payslips are uploaded from the Employee edit
 * dialog, not a separate admin screen.
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "employees", action);
}

export interface Payslip {
  id: string;
  payPeriod: string;
  createdAt: string;
}

const PAYSLIP_COLUMNS = "id, pay_period, created_at";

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
  return (data ?? []).map((row) => ({
    id: row.id,
    payPeriod: row.pay_period,
    createdAt: row.created_at,
  }));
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
 * Admin uploads (or re-uploads, replacing the file) a Payslip PDF for a
 * given Employee and pay period. Requires `employees:update`.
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

  const path = await uploadPayslipFile(personId, payPeriod, file);

  const { data, error } = await admin
    .from("payslips")
    .upsert(
      { person_id: personId, pay_period: payPeriod, file_path: path, uploaded_by: user.id, updated_at: new Date().toISOString() },
      { onConflict: "person_id,pay_period" }
    )
    .select(PAYSLIP_COLUMNS)
    .single();

  if (error || !data) {
    await admin.storage.from("payslips").remove([path]);
    throw new Error(error?.message ?? "ไม่สามารถอัปโหลดสลิปเงินเดือนได้");
  }

  if (existing && existing.file_path !== path) {
    await admin.storage.from("payslips").remove([existing.file_path]);
  }

  void notifyPerson(personId, `สลิปเงินเดือนงวด ${data.pay_period.slice(0, 7)} ออกแล้ว เปิดดูได้ในแอป V-Connect`);
  return { id: data.id, payPeriod: data.pay_period, createdAt: data.created_at };
}
