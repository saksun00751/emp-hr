import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { listDepots, listLedger, type LedgerRow } from "@/lib/fuel/depots";
import { FuelFormProvider } from "./form-options-context";
import { loadFuelFormOptions } from "./form-options";
import { fmtLitres } from "./format";
import { LedgerTable } from "./ledger-table";
import { fuelPageContext, NoAccess } from "./page-context";
import { NewRecordButtons } from "./record-buttons";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "คลังน้ำมัน" };

export default async function FuelOverviewPage() {
  const { supabase, can, stockRead, recordsRead } = await fuelPageContext();
  if (!stockRead && !recordsRead) return <NoAccess title="คลังน้ำมัน" need="fuel_stock:read หรือ fuel_records:read" />;

  const [depots, options] = await Promise.all([listDepots(supabase), loadFuelFormOptions(supabase)]);
  let recent: LedgerRow[] = [];
  if (stockRead) {
    recent = await listLedger(supabase, {
      fromIso: "1970-01-01T00:00:00Z",
      toIso: "2100-01-01T00:00:00Z",
      limit: 20,
    });
  }

  return (
    <FuelFormProvider options={options} can={can}>
      <div className="admin-page">
        <div className="admin-page-header">
          <div className="flex flex-col gap-2">
            <p className="admin-eyebrow">ทรัพย์สิน</p>
            <h1 className="text-3xl font-semibold tracking-tight">คลังน้ำมัน</h1>
          </div>
          <NewRecordButtons />
          <GuideButton guide="fuel" />
        </div>

        {depots.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            ยังไม่มีคลัง — สร้างได้ที่ <Link className="underline" href="/admin/fuel/settings">ตั้งค่า</Link>
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {depots.map((d) => (
              <li key={d.id}>
                {(() => {
                  const card = (
                  <Card className={stockRead ? "transition hover:border-primary" : undefined}>
                    <CardHeader className="flex flex-row items-start justify-between gap-2">
                      <div>
                        <CardTitle>{d.name}</CardTitle>
                        <p className="text-sm text-muted-foreground">
                          {d.fuelTypeName}
                        </p>
                        {d.keeperNames.some(Boolean) && (
                          <p className="text-xs text-muted-foreground">ผู้ดูแล: {d.keeperNames.filter(Boolean).join(", ")}</p>
                        )}
                      </div>
                      {d.isLow && <Badge variant="destructive">ใกล้หมด</Badge>}
                    </CardHeader>
                    <CardContent className="flex flex-col gap-2">
                      <p className="text-2xl font-semibold tabular-nums">
                        {fmtLitres(d.balanceLitres)}
                        <span className="text-sm font-normal text-muted-foreground"> / {fmtLitres(d.capacityLitres)} ลิตร</span>
                      </p>
                      <Progress value={Math.max(0, Math.min(100, (d.balanceLitres / d.capacityLitres) * 100))} />
                    </CardContent>
                  </Card>
                  );
                  return stockRead ? <Link href={`/admin/fuel/depots/${d.id}`}>{card}</Link> : card;
                })()}
              </li>
            ))}
          </ul>
        )}

        {stockRead && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">รายการล่าสุด</h2>
            <LedgerTable rows={recent} showDepot showRunning={false} />
          </section>
        )}
      </div>
    </FuelFormProvider>
  );
}
