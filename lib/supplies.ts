import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, PermissionDeniedError } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { notifyPerson } from "./line";
import { callSupplyRpc } from "./supply-db";
import { SupplyError } from "./supply-errors";
import { parseLines, parseReason, toRpcLines, UUID_RE, type SupplyLineInput } from "./supply-input";
import { loadBalances, loadLines, type LegacySupplyItem, type SupplyRequestLine } from "./supply-lines";
import { isOldestFirst } from "./supply-view";

export { PermissionDeniedError };

export const SUPPLY_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type SupplyStatus = (typeof SUPPLY_STATUSES)[number];
export type SupplyDecision = "approved" | "rejected";
export const SUPPLY_STATUS_LABELS: Record<SupplyStatus, string> = {
  pending: "รออนุมัติ", approved: "อนุมัติ", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิก",
};

/** Legacy free-text line (requests made before the catalog existed). */
export type SupplyItem = LegacySupplyItem;

export interface AdminSupplyLine extends SupplyRequestLine {
  /** Current balance of the item, so the approver sees what is left. */
  inStock: number;
}

export interface AdminSupplyRequest {
  id: string;
  requestNo: number;
  personId: string;
  personName: string;
  recordedVia: "app" | "admin";
  lines: AdminSupplyLine[];
  /** Legacy free-text lines; empty for catalog requests. Approving a legacy request never moves stock. */
  items: SupplyItem[];
  reason: string;
  status: SupplyStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

interface SupplyRow {
  id: string; request_no: number; person_id: string; items: SupplyItem[] | null;
  reason: string; status: SupplyStatus; recorded_via: "app" | "admin"; decision_note: string | null;
  decided_at: string | null; created_at: string;
}

const COLUMNS = "id, request_no, person_id, items, reason, status, recorded_via, decision_note, decided_at, created_at";

function toRequest(row: SupplyRow, personName: string, lines: AdminSupplyLine[]): AdminSupplyRequest {
  return {
    id: row.id, requestNo: Number(row.request_no), personId: row.person_id,
    personName, recordedVia: row.recorded_via, lines,
    items: row.items ?? [], reason: row.reason, status: row.status,
    decisionNote: row.decision_note, decidedAt: row.decided_at, createdAt: row.created_at,
  };
}

export async function listAllSupplies(supabase: SupabaseClient, status: SupplyStatus | null = "pending"): Promise<AdminSupplyRequest[]> {
  await requirePermission(supabase, "supplies", "read");
  let query = supabase.from("supply_requests").select(COLUMNS).order("created_at", { ascending: isOldestFirst(status) }).limit(500);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SupplyRow[];
  if (!rows.length) return [];
  // A supplies approver may not have employees:read; resolve names, lines and stock with the service role
  // only for requests the caller was already allowed to see through supply RLS.
  const admin = createServiceRoleSupabaseClient();
  const ids = [...new Set(rows.map((row) => row.person_id))];
  const names = new Map<string, string>();
  // `.in(...)` puts every id in the URL; chunk to stay under the gateway's limit.
  for (let start = 0; start < ids.length; start += 100) {
    const { data: people, error: peopleError } = await admin
      .from("people").select("id, first_name, last_name").in("id", ids.slice(start, start + 100));
    if (peopleError) throw new Error(peopleError.message);
    for (const person of people ?? []) names.set(person.id, `${person.first_name} ${person.last_name}`.trim());
  }
  const lineMap = await loadLines(admin, rows.map((row) => row.id));
  const balances = await loadBalances(admin, [...new Set([...lineMap.values()].flat().map((line) => line.itemId))]);
  return rows.map((row) => toRequest(
    row,
    names.get(row.person_id) ?? "",
    (lineMap.get(row.id) ?? []).map((line) => ({ ...line, inStock: balances.get(line.itemId) ?? 0 })),
  ));
}

export async function countSuppliesByStatus(supabase: SupabaseClient): Promise<Record<SupplyStatus, number>> {
  await requirePermission(supabase, "supplies", "read");
  const counts = Object.fromEntries(SUPPLY_STATUSES.map((status) => [status, 0])) as Record<SupplyStatus, number>;
  // One count per status: a plain select would be cut off at PostgREST's row cap on large tables.
  await Promise.all(SUPPLY_STATUSES.map(async (status) => {
    const { count, error } = await supabase
      .from("supply_requests").select("id", { count: "exact" }).eq("status", status).limit(1);
    if (error) throw new Error(error.message);
    counts[status] = count ?? 0;
  }));
  return counts;
}

/** The database change is already committed when this runs, so a failed notification must never surface as a failed action. */
async function notifyBestEffort(personId: string, buildMessage: () => Promise<string>): Promise<void> {
  try {
    void notifyPerson(personId, await buildMessage());
  } catch (error) {
    console.error("supply notification skipped", error);
  }
}

async function describeRequest(id: string, decision: SupplyDecision): Promise<string> {
  const admin = createServiceRoleSupabaseClient();
  const lines = (await loadLines(admin, [id])).get(id) ?? [];
  if (lines.length) {
    return lines
      .map((line) => ({ line, qty: decision === "approved" ? (line.qtyApproved ?? line.qtyRequested) : line.qtyRequested }))
      .filter(({ qty }) => qty > 0)
      .map(({ line, qty }) => `${line.itemName} ${qty} ${line.unit}`)
      .join(", ");
  }
  const { data } = await admin.from("supply_requests").select("items").eq("id", id).maybeSingle();
  return ((data?.items ?? []) as SupplyItem[]).map((item) => `${item.name} ${item.quantity} ${item.unit}`).join(", ");
}

/**
 * Approves (optionally with reduced quantities in `lines`; omitted = as requested) or rejects a pending request.
 * Approval deducts stock inside one database function; it fails with insufficient_stock if any item ran short.
 */
export async function decideSupply(
  supabase: SupabaseClient, id: string, decision: SupplyDecision, note: string | null,
  lines: SupplyLineInput[] | null = null,
): Promise<void> {
  const profile = await requirePermission(supabase, "supplies", "update");
  if (!profile) throw new PermissionDeniedError("supplies", "update");
  if (!UUID_RE.test(id)) throw new Error("ไม่พบคำขอเบิกของนี้");
  if (decision !== "approved" && decision !== "rejected") throw new Error("ผลการพิจารณาไม่ถูกต้อง");
  const decisionNote = (note ?? "").trim();
  if (decisionNote.length > 500) throw new Error("หมายเหตุยาวเกิน 500 ตัวอักษร");
  if (decision === "rejected" && !decisionNote) throw new Error("กรุณาระบุเหตุผลที่ไม่อนุมัติ");

  const result = await callSupplyRpc<{ person_id: string; request_no: number }>("supply_decide_request", {
    p_actor: profile.id,
    p_request: id,
    p_decision: decision,
    p_lines: decision === "approved" && lines ? toRpcLines(lines) : null,
    p_note: decisionNote || null,
  });
  await notifyBestEffort(result.person_id, async () =>
    `คำขอเบิกวัสดุอุปกรณ์ เลขที่ ${result.request_no} ${decision === "approved" ? "ได้รับการอนุมัติแล้ว" : "ไม่ได้รับการอนุมัติ"}\n${await describeRequest(id, decision)}${decisionNote ? `\nหมายเหตุ: ${decisionNote}` : ""}`);
}

/** Back office issues stock to an Employee: an already-approved request, deducted at once. Returns the request id. */
export async function adminIssueSupply(supabase: SupabaseClient, personId: string, lines: SupplyLineInput[], reason: string): Promise<string> {
  const profile = await requirePermission(supabase, "supplies", "update");
  if (!profile) throw new PermissionDeniedError("supplies", "update");
  if (!UUID_RE.test(personId)) throw new SupplyError("person_not_found", "ไม่พบพนักงาน");
  const checked = parseLines(lines.map((l) => ({ item_id: l.itemId, qty: l.qty })));
  const id = await callSupplyRpc<string>("supply_admin_issue", {
    p_actor: profile.id, p_person: personId, p_lines: toRpcLines(checked), p_reason: parseReason(reason),
  });
  await notifyBestEffort(personId, async () => `ผู้ดูแลระบบได้ดำเนินการเบิกวัสดุอุปกรณ์ให้ท่านแล้ว\n${await describeRequest(id, "approved")}`);
  return id;
}

export interface SupplyPerson { id: string; name: string }

/** Employees to pick from when issuing on someone's behalf. Needs supplies:update. */
export async function listIssuePeople(supabase: SupabaseClient): Promise<SupplyPerson[]> {
  await requirePermission(supabase, "supplies", "update");
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("people").select("id, first_name, last_name").order("first_name").limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({ id: p.id as string, name: `${p.first_name} ${p.last_name}`.trim() }));
}
