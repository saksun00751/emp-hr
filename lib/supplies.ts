import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, PermissionDeniedError } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { notifyPerson } from "./line";

export { PermissionDeniedError };

export const SUPPLY_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type SupplyStatus = (typeof SUPPLY_STATUSES)[number];
export type SupplyDecision = "approved" | "rejected";
export const SUPPLY_STATUS_LABELS: Record<SupplyStatus, string> = {
  pending: "รออนุมัติ", approved: "อนุมัติ", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิก",
};

export interface SupplyItem { name: string; quantity: number; unit: string }
export interface AdminSupplyRequest {
  id: string;
  requestNo: number;
  personId: string;
  personName: string;
  items: SupplyItem[];
  reason: string;
  status: SupplyStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface SupplyRow {
  id: string; request_no: number; person_id: string; items: SupplyItem[];
  reason: string; status: SupplyStatus; decision_note: string | null;
  decided_at: string | null; created_at: string;
}

const COLUMNS = "id, request_no, person_id, items, reason, status, decision_note, decided_at, created_at";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toRequest(row: SupplyRow, personName: string): AdminSupplyRequest {
  return {
    id: row.id, requestNo: Number(row.request_no), personId: row.person_id,
    personName,
    items: row.items, reason: row.reason, status: row.status,
    decisionNote: row.decision_note, decidedAt: row.decided_at, createdAt: row.created_at,
  };
}

export async function listAllSupplies(supabase: SupabaseClient, status: SupplyStatus | null = "pending"): Promise<AdminSupplyRequest[]> {
  await requirePermission(supabase, "supplies", "read");
  let query = supabase.from("supply_requests").select(COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SupplyRow[];
  if (!rows.length) return [];
  // A supplies approver may not have employees:read; resolve names only for
  // requests the caller was already allowed to see through supply RLS.
  const ids = [...new Set(rows.map((row) => row.person_id))];
  const { data: people, error: peopleError } = await createServiceRoleSupabaseClient()
    .from("people").select("id, first_name, last_name").in("id", ids);
  if (peopleError) throw new Error(peopleError.message);
  const names = new Map((people ?? []).map((person) => [person.id, `${person.first_name} ${person.last_name}`.trim()]));
  return rows.map((row) => toRequest(row, names.get(row.person_id) ?? ""));
}

export async function countSuppliesByStatus(supabase: SupabaseClient): Promise<Record<SupplyStatus, number>> {
  await requirePermission(supabase, "supplies", "read");
  const counts = Object.fromEntries(SUPPLY_STATUSES.map((status) => [status, 0])) as Record<SupplyStatus, number>;
  const { data, error } = await supabase.from("supply_requests").select("status");
  if (error) throw new Error(error.message);
  for (const row of data ?? []) counts[row.status as SupplyStatus] += 1;
  return counts;
}

export async function decideSupply(supabase: SupabaseClient, id: string, decision: SupplyDecision, note: string | null): Promise<void> {
  const profile = await requirePermission(supabase, "supplies", "update");
  if (!profile) throw new PermissionDeniedError("supplies", "update");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอเบิกของนี้");
  if (decision !== "approved" && decision !== "rejected") throw new Error("ผลการพิจารณาไม่ถูกต้อง");
  const decisionNote = (note ?? "").trim();
  if (decisionNote.length > 500) throw new Error("หมายเหตุยาวเกิน 500 ตัวอักษร");
  if (decision === "rejected" && !decisionNote) throw new Error("กรุณาระบุเหตุผลที่ไม่อนุมัติ");

  const now = new Date().toISOString();
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("supply_requests")
    .update({ status: decision, decision_note: decisionNote || null, decided_by: profile.id, decided_at: now, updated_at: now })
    .eq("id", id).eq("status", "pending")
    .select("person_id, request_no, items").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");
  const items = (data.items as SupplyItem[]).map((item) => `${item.name} ${item.quantity} ${item.unit}`).join(", ");
  void notifyPerson(data.person_id, `คำขอเบิกของ #${data.request_no} ${decision === "approved" ? "ได้รับการอนุมัติแล้ว" : "ไม่ได้รับการอนุมัติ"}\n${items}${decisionNote ? `\nหมายเหตุ: ${decisionNote}` : ""}`);
}
