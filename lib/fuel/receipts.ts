import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface FuelReceipt {
  id: string;
  depotId: string;
  receivedAt: string;
  litres: number;
  unitPrice: number;
  totalAmount: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  /** Documents 2-3 of a receipt recorded from the app; back-office edits keep them. */
  extraAttachmentPaths: string[];
  recordedVia: "admin" | "app";
  note: string | null;
}

export interface SaveReceiptInput {
  id?: string | null;
  depotId: string;
  /** ISO timestamp */
  receivedAt: string;
  litres: number;
  unitPrice: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  note: string | null;
}

const COLUMNS =
  "id, depot_id, received_at, litres, unit_price, total_amount, supplier_name, document_no, attachment_path, extra_attachment_paths, recorded_via, note";

interface ReceiptRow {
  id: string;
  depot_id: string;
  received_at: string;
  litres: number;
  unit_price: number;
  total_amount: number;
  supplier_name: string | null;
  document_no: string | null;
  attachment_path: string | null;
  extra_attachment_paths: string[] | null;
  recorded_via: "admin" | "app";
  note: string | null;
}

function toReceipt(row: ReceiptRow): FuelReceipt {
  return {
    id: row.id,
    depotId: row.depot_id,
    receivedAt: row.received_at,
    litres: Number(row.litres),
    unitPrice: Number(row.unit_price),
    totalAmount: Number(row.total_amount),
    supplierName: row.supplier_name,
    documentNo: row.document_no,
    attachmentPath: row.attachment_path,
    extraAttachmentPaths: row.extra_attachment_paths ?? [],
    recordedVia: row.recorded_via,
    note: row.note,
  };
}

export async function getReceipt(supabase: SupabaseClient, id: string): Promise<FuelReceipt | null> {
  await requireFuel(supabase, "fuel_stock", "read");
  const { data, error } = await supabase.from("fuel_receipts").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toReceipt(data as ReceiptRow) : null;
}

export async function saveReceipt(supabase: SupabaseClient, input: SaveReceiptInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
  if (!input.depotId) throw new Error("กรุณาเลือกคลัง");
  if (!input.receivedAt || Number.isNaN(Date.parse(input.receivedAt))) throw new Error("กรุณาระบุวันเวลาที่รับ");
  if (!Number.isFinite(input.litres) || input.litres <= 0) throw new Error("จำนวนลิตรต้องมากกว่า 0");
  if (!Number.isFinite(input.unitPrice) || input.unitPrice < 0) throw new Error("ราคาต่อลิตรต้องไม่ติดลบ");

  return callFuelRpc<string>("fuel_save_receipt", {
    p_actor: actor,
    p_id: input.id ?? null,
    p_depot_id: input.depotId,
    p_received_at: input.receivedAt,
    p_litres: input.litres,
    p_unit_price: input.unitPrice,
    p_supplier_name: input.supplierName,
    p_document_no: input.documentNo,
    p_attachment_path: input.attachmentPath,
    p_note: input.note,
  });
}

export async function deleteReceipt(supabase: SupabaseClient, id: string): Promise<void> {
  const actor = await requireFuel(supabase, "fuel_stock", "delete");
  await callFuelRpc<null>("fuel_delete_receipt", { p_actor: actor, p_id: id });
}

/**
 * Receipts sharing a document number (case-insensitive), for the duplicate
 * warning in the receipt modal. A duplicate never blocks saving.
 */
export async function findReceiptsByDocumentNo(
  supabase: SupabaseClient,
  documentNo: string,
  excludeId?: string | null
): Promise<Array<{ id: string; receivedAt: string; depotName: string }>> {
  await requireFuel(supabase, "fuel_stock", "read");
  const doc = documentNo.trim();
  if (!doc) return [];
  let query = supabase
    .from("fuel_receipts")
    .select("id, received_at, fuel_depots(name)")
    .ilike("document_no", doc.replace(/[\\%_]/g, (c) => `\\${c}`));
  if (excludeId) query = query.neq("id", excludeId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Array<{ id: string; received_at: string; fuel_depots: { name: string } | null }>).map(
    (row) => ({ id: row.id, receivedAt: row.received_at, depotName: row.fuel_depots?.name ?? "" })
  );
}
