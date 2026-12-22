import type { SupabaseClient } from "@supabase/supabase-js";

/** Legacy free-text line from before the catalog existed (supply_requests.items). */
export interface LegacySupplyItem {
  name: string;
  quantity: number;
  unit: string;
}

export interface SupplyRequestLine {
  itemId: string;
  itemName: string;
  unit: string;
  qtyRequested: number;
  qtyApproved: number | null;
}

interface LineRow {
  request_id: string;
  item_id: string;
  qty_requested: number;
  qty_approved: number | null;
  supply_items: { name: string; supply_units: { name: string } | { name: string }[] | null } | { name: string; supply_units: { name: string } | { name: string }[] | null }[] | null;
}

/** `.in(...)` puts every id in the URL; ~100 uuids per request keeps it well under the gateway's limit. */
const ID_CHUNK = 100;
function chunk<T>(values: T[]): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < values.length; start += ID_CHUNK) chunks.push(values.slice(start, start + ID_CHUNK));
  return chunks;
}

export function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/** Lines of the given requests, keyed by request id, ordered by item name. Needs a service-role client. */
export async function loadLines(db: SupabaseClient, requestIds: string[]): Promise<Map<string, SupplyRequestLine[]>> {
  const result = new Map<string, SupplyRequestLine[]>();
  if (!requestIds.length) return result;
  const rows: LineRow[] = [];
  for (const ids of chunk(requestIds)) {
    const { data, error } = await db
      .from("supply_request_lines")
      .select("request_id, item_id, qty_requested, qty_approved, supply_items ( name, supply_units ( name ) )")
      .in("request_id", ids);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as LineRow[]));
  }
  for (const row of rows) {
    const item = one(row.supply_items);
    const line: SupplyRequestLine = {
      itemId: row.item_id,
      itemName: item?.name ?? "",
      unit: one(item?.supply_units)?.name ?? "",
      qtyRequested: row.qty_requested,
      qtyApproved: row.qty_approved,
    };
    result.set(row.request_id, [...(result.get(row.request_id) ?? []), line]);
  }
  for (const lines of result.values()) lines.sort((a, b) => a.itemName.localeCompare(b.itemName, "th"));
  return result;
}

/** Current balance per item id (the supply_item_stock view). Needs a service-role client. */
export async function loadBalances(db: SupabaseClient, itemIds: string[]): Promise<Map<string, number>> {
  const balances = new Map<string, number>();
  if (!itemIds.length) return balances;
  for (const ids of chunk(itemIds)) {
    const { data, error } = await db.from("supply_item_stock").select("item_id, balance").in("item_id", ids);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as unknown as { item_id: string; balance: number }[]) balances.set(row.item_id, row.balance);
  }
  return balances;
}

export interface ItemStock {
  balance: number;
  movementCount: number;
}

/** Balance and ledger size per item id (the supply_item_stock view). Needs a service-role client. */
export async function loadStock(db: SupabaseClient, itemIds: string[]): Promise<Map<string, ItemStock>> {
  const stock = new Map<string, ItemStock>();
  for (const ids of chunk(itemIds)) {
    const { data, error } = await db.from("supply_item_stock").select("item_id, balance, movement_count").in("item_id", ids);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as unknown as { item_id: string; balance: number; movement_count: number }[]) {
      stock.set(row.item_id, { balance: row.balance, movementCount: row.movement_count });
    }
  }
  return stock;
}
