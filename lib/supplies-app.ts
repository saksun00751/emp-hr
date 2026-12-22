import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { signedSupplyPhotoUrls } from "./supply-photos";
import { callSupplyRpc } from "./supply-db";
import { SupplyError } from "./supply-errors";
import { parseClientRequestId, parseLines, parseReason, toRpcLines, UUID_RE } from "./supply-input";
import { loadBalances, loadLines, one, type LegacySupplyItem, type SupplyRequestLine } from "./supply-lines";

/**
 * Employee App side of supplies. The caller is identified by the `person_id` of a verified Employee App
 * Access Token (same posture as lib/repairs.ts). Employees can only browse the catalog and manage their
 * own requests; nothing here writes the catalog or stock directly.
 */

export type AppSupplyStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface AppSupplyItem { id: string; name: string; unit: string; inStock: number; photoUrl: string | null }
export interface AppSupplyCategory { id: string; name: string; items: AppSupplyItem[] }

export interface AppSupplyRequest {
  id: string;
  requestNo: number;
  status: AppSupplyStatus;
  reason: string;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  recordedVia: "app" | "admin";
  lines: SupplyRequestLine[];
  /** Pre-catalog free-text lines; empty for catalog requests. */
  legacyItems: LegacySupplyItem[];
}

/** Active categories with their active items and current balance. Empty categories are omitted. */
export async function getSupplyCatalog(): Promise<AppSupplyCategory[]> {
  const admin = createServiceRoleSupabaseClient();
  const [categories, items] = await Promise.all([
    admin.from("supply_categories").select("id, name").eq("is_active", true),
    admin.from("supply_items").select("id, name, category_id, photo_path, supply_units ( name )").eq("is_active", true),
  ]);
  if (categories.error) throw new Error(categories.error.message);
  if (items.error) throw new Error(items.error.message);
  const rows = (items.data ?? []) as unknown as {
    id: string; name: string; category_id: string; photo_path: string | null; supply_units: { name: string } | { name: string }[] | null;
  }[];
  const [balances, photoUrls] = await Promise.all([loadBalances(admin, rows.map((row) => row.id)), signedSupplyPhotoUrls(rows.map((row) => row.photo_path))]);
  const byCategory = new Map<string, AppSupplyItem[]>();
  for (const row of rows) {
    const item = { id: row.id, name: row.name, unit: one(row.supply_units)?.name ?? "", inStock: balances.get(row.id) ?? 0, photoUrl: row.photo_path ? photoUrls.get(row.photo_path) ?? null : null };
    byCategory.set(row.category_id, [...(byCategory.get(row.category_id) ?? []), item]);
  }
  return ((categories.data ?? []) as unknown as { id: string; name: string }[])
    .filter((category) => byCategory.has(category.id))
    .sort((a, b) => a.name.localeCompare(b.name, "th"))
    .map((category) => ({
      ...category,
      items: byCategory.get(category.id)!.sort((a, b) => a.name.localeCompare(b.name, "th")),
    }));
}

const COLUMNS = "id, request_no, status, reason, decision_note, decided_at, created_at, recorded_via, items";

async function fetchMine(personId: string, onlyId?: string): Promise<AppSupplyRequest[]> {
  const admin = createServiceRoleSupabaseClient();
  let query = admin.from("supply_requests").select(COLUMNS).eq("person_id", personId)
    .order("created_at", { ascending: false }).limit(100);
  if (onlyId) query = query.eq("id", onlyId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as {
    id: string; request_no: number; status: AppSupplyStatus; reason: string; decision_note: string | null;
    decided_at: string | null; created_at: string; recorded_via: "app" | "admin"; items: LegacySupplyItem[] | null;
  }[];
  const lineMap = await loadLines(admin, rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    requestNo: Number(row.request_no),
    status: row.status,
    reason: row.reason,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
    recordedVia: row.recorded_via,
    lines: lineMap.get(row.id) ?? [],
    legacyItems: row.items ?? [],
  }));
}

export function listMySupplies(personId: string): Promise<AppSupplyRequest[]> {
  return fetchMine(personId);
}

/** Validates the raw body, then creates a pending request (idempotent on clientRequestId). */
export async function submitSupply(
  personId: string,
  input: { lines: unknown; reason: unknown; clientRequestId: unknown },
): Promise<AppSupplyRequest> {
  const lines = parseLines(input.lines);
  const reason = parseReason(input.reason);
  const clientRequestId = parseClientRequestId(input.clientRequestId);
  const id = await callSupplyRpc<string>("supply_submit_request", {
    p_person: personId, p_lines: toRpcLines(lines), p_reason: reason, p_client_request_id: clientRequestId,
  });
  const [request] = await fetchMine(personId, id);
  return request;
}

/** Cancels the caller's own request while it is still pending. */
export async function cancelMySupply(personId: string, requestId: string): Promise<AppSupplyRequest> {
  if (!UUID_RE.test(requestId)) throw new SupplyError("not_found", "ไม่พบรายการนี้");
  await callSupplyRpc("supply_cancel_request", { p_person: personId, p_request: requestId });
  const [request] = await fetchMine(personId, requestId);
  return request;
}
