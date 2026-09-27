import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { listLedger } from "@/lib/fuel/depots";
import { MAX_REPORT_DAYS, MAX_REPORT_ROWS, normalizeReportRange } from "@/lib/reports";
import { fmtDateTime, fmtLitres } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "รายงานคลังน้ำมัน" };

function nextDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function bangkokStart(value: string) {
  return new Date(`${value}T00:00:00+07:00`).toISOString();
}

const KIND_LABELS = {
  receipt: "รับเข้า",
  issue: "จ่ายออก",
  transfer_in: "โอนเข้า",
  transfer_out: "โอนออก",
} as const;

export default async function FuelReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead || !recordsRead) {
    return <NoAccess title="รายงานคลังน้ำมัน" need="fuel_stock:read และ fuel_records:read" />;
  }

  const today = bangkokDate(new Date());
  const range = normalizeReportRange(await searchParams, today);
  const rows = await listLedger(supabase, {
    fromIso: bangkokStart(range.from),
    toIso: bangkokStart(nextDate(range.to)),
    limit: 5001,
  });
  const page = rows.slice(0, MAX_REPORT_ROWS);
  const sumKind = (kind: (typeof rows)[number]["kind"]) =>
    Math.abs(rows.filter((row) => row.kind === kind).reduce((sum, row) => sum + row.deltaLitres, 0));
  const received = sumKind("receipt");
  const issued = sumKind("issue");
  const transferred = sumKind("transfer_in") + sumKind("transfer_out");

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">รายงานตามช่วงวันที่</p>
          <h1 className="text-3xl font-semibold tracking-tight">รายงานคลังน้ำมัน</h1>
          <p className="text-sm text-muted-foreground">สรุปรับเข้า จ่ายออก และโอนย้ายตามช่วงวันที่ที่เลือก</p>
        </div>
      </div>
      <FuelNav active="/admin/fuel/reports" />

      <form className="admin-panel flex flex-wrap items-end gap-3 p-4 sm:p-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">ตั้งแต่วันที่</Label>
          <Input id="from" name="from" type="date" defaultValue={range.from} max={today} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">ถึงวันที่</Label>
          <Input id="to" name="to" type="date" defaultValue={range.to} max={today} />
        </div>
        <Button type="submit">แสดงรายงาน</Button>
        <p className="w-full text-xs text-muted-foreground sm:w-auto sm:self-center sm:pb-2">
          เลือกช่วงเวลาได้สูงสุด {MAX_REPORT_DAYS.toLocaleString("th-TH")} วัน
        </p>
      </form>

      <section className="admin-panel grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        <Metric label="รายการเคลื่อนไหว" value={rows.length.toLocaleString("th-TH")} />
        <Metric label="รับเข้ารวม" value={`${fmtLitres(received)} ลิตร`} />
        <Metric label="จ่ายออกรวม" value={`${fmtLitres(issued)} ลิตร`} />
        <Metric label="โอนย้ายรวม" value={`${fmtLitres(transferred)} ลิตร`} />
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">รายละเอียดการเคลื่อนไหว</h2>
            <p className="mt-1 text-xs text-muted-foreground">{range.from} ถึง {range.to}</p>
          </div>
          {rows.length > MAX_REPORT_ROWS && (
            <p className="text-xs text-amber-700 dark:text-amber-400">แสดง {MAX_REPORT_ROWS.toLocaleString("th-TH")} รายการล่าสุด กรุณาลดช่วงวันที่</p>
          )}
        </div>
        {page.length ? (
          <div className="admin-panel overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>วันเวลา</TableHead><TableHead>คลัง</TableHead><TableHead>ประเภท</TableHead>
                  <TableHead>รายละเอียด</TableHead><TableHead className="text-right">จำนวน</TableHead>
                  <TableHead className="text-right">คงเหลือ</TableHead><TableHead>ผู้บันทึก</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.map((row) => (
                  <TableRow key={`${row.kind}-${row.id}`}>
                    <TableCell className="whitespace-nowrap">{fmtDateTime(row.occurredAt)}</TableCell>
                    <TableCell className="whitespace-nowrap">{row.depotName}</TableCell>
                    <TableCell className="whitespace-nowrap">{KIND_LABELS[row.kind]}</TableCell>
                    <TableCell className="min-w-44">{row.label || "—"}</TableCell>
                    <TableCell className={`whitespace-nowrap text-right tabular-nums ${row.deltaLitres < 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                      {row.deltaLitres > 0 ? "+" : ""}{fmtLitres(row.deltaLitres)} ลิตร
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtLitres(row.runningBalance)} ลิตร</TableCell>
                    <TableCell className="whitespace-nowrap">{row.recordedBy || (row.recordedVia === "app" ? "แอปพนักงาน" : "—")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-primary/25 px-6 py-12 text-center text-sm text-muted-foreground">ไม่มีรายการน้ำมันในช่วงวันที่เลือก</div>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="flex min-h-28 flex-col justify-between p-5"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-4 text-2xl font-semibold tracking-tight tabular-nums">{value}</p></div>;
}
