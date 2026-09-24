import type { SupabaseClient } from "@supabase/supabase-js";
import { callFuelRpc, requireFuel } from "./access";
import { toCsv } from "./csv";

export interface MonthlyDepotSummary {
  depotId: string;
  depotName: string;
  fuelTypeName: string;
  isActive: boolean;
  receivedLitres: number;
  receivedAmount: number;
  issuedLitres: number;
  transferredInLitres: number;
  transferredOutLitres: number;
  closingBalance: number;
}

interface SummaryRow {
  depot_id: string;
  depot_name: string;
  fuel_type_name: string;
  is_active: boolean;
  received_litres: number;
  received_amount: number;
  issued_litres: number;
  transferred_in_litres: number;
  transferred_out_litres: number;
  closing_balance: number;
}

/** `month` is `YYYY-MM` (Bangkok). Requires fuel_stock:read and fuel_records:read. */
export async function monthlySummary(supabase: SupabaseClient, month: string): Promise<MonthlyDepotSummary[]> {
  await requireFuel(supabase, "fuel_stock", "read");
  await requireFuel(supabase, "fuel_records", "read");
  const rows = await callFuelRpc<SummaryRow[]>("fuel_monthly_summary", { p_month: `${month}-01` });
  return (rows ?? []).map((row) => ({
    depotId: row.depot_id,
    depotName: row.depot_name,
    fuelTypeName: row.fuel_type_name,
    isActive: row.is_active,
    receivedLitres: Number(row.received_litres),
    receivedAmount: Number(row.received_amount),
    issuedLitres: Number(row.issued_litres),
    transferredInLitres: Number(row.transferred_in_litres),
    transferredOutLitres: Number(row.transferred_out_litres),
    closingBalance: Number(row.closing_balance),
  }));
}

export function monthlySummaryCsv(rows: MonthlyDepotSummary[]): string {
  return toCsv(
    ["คลัง", "ชนิดน้ำมัน", "รับเข้า (ลิตร)", "รับเข้า (บาท)", "จ่ายออก (ลิตร)", "ย้ายเข้า (ลิตร)", "ย้ายออก (ลิตร)", "คงเหลือปลายเดือน (ลิตร)"],
    rows.map((r) => [
      r.depotName,
      r.fuelTypeName,
      r.receivedLitres.toFixed(2),
      r.receivedAmount.toFixed(2),
      r.issuedLitres.toFixed(2),
      r.transferredInLitres.toFixed(2),
      r.transferredOutLitres.toFixed(2),
      r.closingBalance.toFixed(2),
    ])
  );
}
