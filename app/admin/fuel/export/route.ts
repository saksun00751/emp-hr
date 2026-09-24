import { listLedger } from "@/lib/fuel/depots";
import { toCsv } from "@/lib/fuel/csv";
import { bangkokDayRange, isMonth, isYmd } from "@/lib/fuel/dates";
import { monthlySummary, monthlySummaryCsv } from "@/lib/fuel/reports";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function csvResponse(body: string, filename: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const supabase = await createServerActionSupabaseClient();

  try {
    if (url.searchParams.get("kind") === "monthly") {
      const month = url.searchParams.get("month") ?? "";
      if (!isMonth(month)) return new Response("invalid month", { status: 400 });
      return csvResponse(monthlySummaryCsv(await monthlySummary(supabase, month)), `fuel-monthly-${month}.csv`);
    }

    const depotId = url.searchParams.get("depot");
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    if (!depotId || !UUID.test(depotId) || !isYmd(from) || !isYmd(to)) return new Response("invalid range", { status: 400 });

    const rows = await listLedger(supabase, { depotId, ...bangkokDayRange(from, to) });
    const body = toCsv(
      ["วันเวลา", "ประเภท", "รายละเอียด", "ลิตร", "คงเหลือ", "ผู้บันทึก"],
      rows.map((r) => [
        new Date(r.occurredAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }),
        { receipt: "รับ", issue: "จ่าย", transfer_in: "ย้ายเข้า", transfer_out: "ย้ายออก" }[r.kind],
        r.kind === "transfer_in" ? `จาก ${r.label}` : r.kind === "transfer_out" ? `ไปที่ ${r.label}` : r.label,
        r.deltaLitres.toFixed(2),
        r.runningBalance.toFixed(2),
        r.recordedBy,
      ])
    );
    return csvResponse(body, `fuel-ledger-${from}-${to}.csv`);
  } catch (err) {
    if (err instanceof PermissionDeniedError) return new Response("forbidden", { status: 403 });
    throw err;
  }
}
