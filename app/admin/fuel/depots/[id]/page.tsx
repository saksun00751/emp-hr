import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getDepot, listLedger } from "@/lib/fuel/depots";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { bangkokDate } from "@/lib/attendance-geo";
import { FuelFormProvider } from "../../form-options-context";
import { loadFuelFormOptions } from "../../form-options";
import { fmtLitres } from "../../format";
import { LedgerTable } from "../../ledger-table";
import { fuelPageContext, NoAccess } from "../../page-context";
import { NewRecordButtons } from "../../record-buttons";
import { GuideButton } from "@/app/admin/_components/guide-button";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata = { title: "รายละเอียดคลัง" };

export default async function DepotPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, can, stockRead } = await fuelPageContext();
  if (!stockRead) return <NoAccess title="รายละเอียดคลัง" need="fuel_stock:read" />;

  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;

  const depot = await getDepot(supabase, id);
  if (!depot) notFound();

  const [rows, options] = await Promise.all([
    listLedger(supabase, { depotId: id, ...bangkokDayRange(from, to) }),
    loadFuelFormOptions(supabase),
  ]);

  const exportHref = `/admin/fuel/export?kind=ledger&depot=${id}&from=${from}&to=${to}`;

  return (
    <FuelFormProvider options={options} can={can}>
      <div className="admin-page">
        <div className="admin-page-header">
          <div className="flex flex-col gap-2">
            <p className="admin-eyebrow">
              <Link href="/admin/fuel" className="underline">คลังน้ำมัน</Link> / {depot.fuelTypeName}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">
              {depot.name} {!depot.isActive && <span className="text-base text-muted-foreground">(ปิดใช้งาน)</span>}
            </h1>
          </div>
          {depot.isActive && <NewRecordButtons defaultDepotId={depot.id} />}
          <GuideButton guide="fuel" />
        </div>

        <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["น้ำมันคงเหลือ", depot.openingBalanceLitres],
            ["รับรวม", depot.receivedLitres],
            ["จ่ายรวม", depot.issuedLitres],
            ["ย้ายเข้ารวม", depot.transferredInLitres],
            ["ย้ายออกรวม", depot.transferredOutLitres],
            ["คงเหลือ", depot.balanceLitres],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-lg border bg-card p-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums">{fmtLitres(value as number)} ลิตร</dd>
            </div>
          ))}
        </dl>

        <form key={`${from}|${to}`} className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="from">ตั้งแต่</Label>
            <Input id="from" name="from" type="date" defaultValue={from} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="to">ถึง</Label>
            <Input id="to" name="to" type="date" defaultValue={to} />
          </div>
          <Button type="submit" variant="outline">กรอง</Button>
          <a href={exportHref} className="text-sm underline">ส่งออก CSV</a>
        </form>

        <LedgerTable rows={rows} showDepot={false} showRunning />
      </div>
    </FuelFormProvider>
  );
}
