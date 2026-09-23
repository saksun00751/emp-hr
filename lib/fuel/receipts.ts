import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";

export interface SaveReceiptInput {
  id?: string | null;
  depotId: string;
  receivedAt: string;
  litres: number;
  unitPrice: number;
  supplierName: string | null;
  documentNo: string | null;
  attachmentPath: string | null;
  note: string | null;
}

export async function saveReceipt(supabase: SupabaseClient, input: SaveReceiptInput): Promise<string> {
  const actor = await requireFuel(supabase, "fuel_stock", input.id ? "update" : "create");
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
