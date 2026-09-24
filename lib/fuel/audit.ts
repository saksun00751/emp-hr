import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAnyFuelRead, serviceRole } from "./access";
import { diffAuditData, type AuditChange } from "./audit-diff";

export const AUDIT_TABLES = ["fuel_types", "fuel_depots", "fuel_receipts", "fuel_issues", "fuel_transfers"] as const;
export type AuditTable = (typeof AUDIT_TABLES)[number];

export const AUDIT_TABLE_LABELS: Record<AuditTable, string> = {
  fuel_types: "ชนิดน้ำมัน",
  fuel_depots: "คลัง",
  fuel_receipts: "รับน้ำมัน",
  fuel_issues: "จ่ายน้ำมัน",
  fuel_transfers: "ย้ายน้ำมัน",
};

export interface AuditEntry {
  id: number;
  tableName: AuditTable;
  rowId: string;
  action: "insert" | "update" | "delete";
  changedAt: string;
  changedByName: string | null;
  changes: AuditChange[];
}

/**
 * Newest first. RLS limits rows to the tables the caller may read
 * (issue rows need fuel_records:read; everything else fuel_stock:read).
 */
export async function listAuditLog(
  supabase: SupabaseClient,
  options: { fromIso: string; toIso: string; table?: AuditTable | null; limit?: number }
): Promise<AuditEntry[]> {
  await requireAnyFuelRead(supabase);
  let query = supabase
    .from("fuel_audit_log")
    .select("id, table_name, row_id, action, old_data, new_data, changed_by, changed_at")
    .gte("changed_at", options.fromIso)
    .lt("changed_at", options.toIso)
    .order("id", { ascending: false })
    .limit(options.limit ?? 500);
  if (options.table) query = query.eq("table_name", options.table);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = data ?? [];
  const actorIds = [...new Set(rows.map((r) => r.changed_by).filter((id): id is string => !!id))];
  const names = new Map<string, string>();
  // Chunked so many distinct actors never exceed PostgREST's URL length limit.
  for (let i = 0; i < actorIds.length; i += 100) {
    const { data: profiles, error: profileError } = await serviceRole()
      .from("profiles")
      .select("id, username, display_name")
      .in("id", actorIds.slice(i, i + 100));
    if (profileError) throw new Error(profileError.message);
    for (const p of profiles ?? []) names.set(p.id, p.display_name ?? p.username);
  }

  return rows.map((r) => ({
    id: r.id,
    tableName: r.table_name as AuditTable,
    rowId: r.row_id,
    action: r.action,
    changedAt: r.changed_at,
    changedByName: r.changed_by ? (names.get(r.changed_by) ?? null) : null,
    changes: diffAuditData(r.old_data, r.new_data),
  }));
}
