import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { isMonth } from "@/lib/fuel/dates";
import { monthlySummary } from "@/lib/fuel/reports";
import { fmtBaht, fmtLitres } from "../format";
import { FuelNav } from "../fuel-nav";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "รายงานน้ำมันรายเดือน" };

export default async function FuelReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead || !recordsRead) {
    return <NoAccess title="รายงานน้ำมันรายเดือน" need="fuel_stock:read และ fuel_records:read" />;
  }

  const sp = await searchParams;
  const month = typeof sp.month === "string" && isMonth(sp.month) ? sp.month : bangkokDate(new Date()).slice(0, 7);
  const rows = await monthlySummary(supabase, month);
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + pick(r), 0);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">รายงานรายเดือน</h1>
        </div>
      </div>
      <FuelNav active="/admin/fuel/reports" />

      <form className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="month">เดือน</Label>
          <Input id="month" name="month" type="month" defaultValue={month} />
        </div>
        <Button type="submit" variant="outline">ดูรายงาน</Button>
        <a className="text-sm underline" href={`/admin/fuel/export?kind=monthly&month=${month}`}>ส่งออก CSV</a>
      </form>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>คลัง</TableHead>
            <TableHead>ชนิด</TableHead>
            <TableHead className="text-right">รับเข้า (ลิตร)</TableHead>
            <TableHead className="text-right">รับเข้า (บาท)</TableHead>
            <TableHead className="text-right">จ่ายออก (ลิตร)</TableHead>
            <TableHead className="text-right">ย้ายเข้า (ลิตร)</TableHead>
            <TableHead className="text-right">ย้ายออก (ลิตร)</TableHead>
            <TableHead className="text-right">คงเหลือปลายเดือน</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.depotId}>
              <TableCell>{r.depotName}{!r.isActive && " (ปิดใช้งาน)"}</TableCell>
              <TableCell>{r.fuelTypeName}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.receivedLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtBaht(r.receivedAmount)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.issuedLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.transferredInLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.transferredOutLitres)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtLitres(r.closingBalance)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={2}>รวม</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.receivedLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtBaht(sum((r) => r.receivedAmount))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.issuedLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.transferredInLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.transferredOutLitres))}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtLitres(sum((r) => r.closingBalance))}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
