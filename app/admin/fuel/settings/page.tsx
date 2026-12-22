import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listDepots } from "@/lib/fuel/depots";
import { listFuelTypes } from "@/lib/fuel/fuel-types";
import { fmtLitres } from "../format";
import { fuelPageContext, NoAccess } from "../page-context";
import { DepotDialog } from "./depot-dialog";
import { DepotActiveToggle, DepotDeleteButton, FuelTypeCard, NewFuelTypeCard } from "./settings-forms";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "ตั้งค่าคลังน้ำมัน" };

export default async function FuelSettingsPage() {
  const { supabase, stockRead, can } = await fuelPageContext();
  if (!stockRead) return <NoAccess title="ตั้งค่าคลังน้ำมัน" need="fuel_stock:read" />;

  // Depots and fuel types are governed by fuel_stock; the receipt flags in `can` are those same grants.
  const canCreate = can.receiptCreate;
  const canUpdate = can.receiptUpdate;
  const canDelete = can.receiptDelete;

  const [depots, allTypes] = await Promise.all([
    listDepots(supabase, { includeInactive: true }),
    listFuelTypes(supabase, { includeInactive: true }),
  ]);
  const activeTypes = allTypes.filter((t) => t.isActive);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ตั้งค่า</h1>
        </div>
        {canCreate && <DepotDialog fuelTypes={activeTypes} />}
        <GuideButton guide="fuelSettings" />
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">คลัง</h2>
        <div className="admin-panel overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ชื่อ</TableHead>
                <TableHead>ชนิด</TableHead>
                <TableHead>ผู้ดูแล</TableHead>
                <TableHead className="text-right">ความจุ</TableHead>
                <TableHead className="text-right">จุดเตือน</TableHead>
                <TableHead className="text-right">น้ำมันคงเหลือ</TableHead>
                <TableHead className="text-right">คงเหลือ</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {depots.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>{d.name}</TableCell>
                  <TableCell>{d.fuelTypeName}</TableCell>
                  <TableCell>{d.keeperNames.filter(Boolean).join(", ") || "-"}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtLitres(d.capacityLitres)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtLitres(d.lowStockLitres)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtLitres(d.openingBalanceLitres)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmtLitres(d.balanceLitres)}</TableCell>
                  <TableCell>{d.isActive ? <Badge variant="secondary">ใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {canUpdate && <DepotDialog depot={d} fuelTypes={activeTypes} />}
                      {canUpdate && <DepotActiveToggle id={d.id} isActive={d.isActive} />}
                      {canDelete && d.receivedLitres + d.issuedLitres + d.transferredInLitres + d.transferredOutLitres === 0 && <DepotDeleteButton id={d.id} />}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">ชนิดน้ำมัน</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {canCreate && <NewFuelTypeCard />}
          {allTypes.map((t) => (
            <FuelTypeCard
              key={t.id}
              fuelType={t}
              depotCount={depots.filter((d) => d.fuelTypeId === t.id).length}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
