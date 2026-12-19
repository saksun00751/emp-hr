import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { listIssueFormOptions, listVehicleHistory } from "@/lib/fuel/issues";
import { fmtDateTime, fmtLitres } from "../format";
import { fuelPageContext, NoAccess } from "../page-context";

export const metadata = { title: "ประวัติการเติมรายคัน" };

export default async function VehicleHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, recordsRead } = await fuelPageContext();
  if (!recordsRead) return <NoAccess title="ประวัติการเติมรายคัน" need="fuel_records:read" />;

  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;
  const requestedVehicle = typeof sp.vehicle === "string" ? sp.vehicle : "";

  const { vehicles } = await listIssueFormOptions(supabase);
  // Only ids from the picker are honoured; anything else is treated as "no vehicle".
  const vehicleId = vehicles.some((v) => v.id === requestedVehicle) ? requestedVehicle : "";
  const rows = vehicleId ? await listVehicleHistory(supabase, vehicleId, bangkokDayRange(from, to)) : [];
  const totalLitres = rows.reduce((sum, r) => sum + r.litres, 0);
  const totalDistance = rows.reduce((sum, r) => sum + (r.distance ?? 0), 0);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ประวัติการเติมรายคัน</h1>
        </div>
      </div>

      <form key={`${vehicleId}|${from}|${to}`} className="admin-panel flex flex-wrap items-end gap-3 p-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="vehicle">รถ</Label>
          <NativeSelect id="vehicle" name="vehicle" defaultValue={vehicleId}>
            <NativeSelectOption value="">เลือกรถ</NativeSelectOption>
            {vehicles.map((v) => (
              <NativeSelectOption key={v.id} value={v.id}>{v.label}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="from">ตั้งแต่</Label>
          <Input id="from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="to">ถึง</Label>
          <Input id="to" name="to" type="date" defaultValue={to} />
        </div>
        <Button type="submit" variant="outline">ดูประวัติ</Button>
      </form>

      {vehicleId && (
        <>
          <p className="text-sm text-muted-foreground">
            รวม {fmtLitres(totalLitres)} ลิตร · ระยะทางที่คำนวณได้ {totalDistance.toLocaleString("en-US")}
            {totalDistance > 0 && totalLitres > 0 && <> · เฉลี่ย {fmtLitres(totalDistance / totalLitres)} ต่อลิตร</>}
          </p>
          {rows.length === 0 ? (
            <p className="admin-empty">ไม่มีรายการในช่วงนี้</p>
          ) : (
            <div className="admin-panel overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>วันเวลา</TableHead>
                    <TableHead>คลัง</TableHead>
                    <TableHead>ผู้รับ</TableHead>
                    <TableHead className="text-right">ลิตร</TableHead>
                    <TableHead className="text-right">เลขไมล์</TableHead>
                    <TableHead className="text-right">ระยะ</TableHead>
                    <TableHead className="text-right">ต่อลิตร</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap">{fmtDateTime(r.issuedAt)}</TableCell>
                      <TableCell>{r.depotName}</TableCell>
                      <TableCell>{r.employeeName}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtLitres(r.litres)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.odometer?.toLocaleString("en-US") ?? "-"}
                        {r.odometerWentBackwards && <Badge variant="destructive" className="ml-2">เลขไมล์ถอยหลัง</Badge>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.distance?.toLocaleString("en-US") ?? "-"}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.perLitre === null ? "-" : fmtLitres(r.perLitre)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
