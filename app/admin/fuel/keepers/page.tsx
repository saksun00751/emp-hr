import { listDepots, listKeeperCandidates } from "@/lib/fuel/depots";
import { fuelPageContext, NoAccess } from "../page-context";
import { DepotKeepersCard } from "./depot-keepers-card";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "ผู้จัดการคลังน้ำมัน" };

export default async function FuelKeepersPage() {
  const { supabase, stockRead, can } = await fuelPageContext();
  if (!stockRead) return <NoAccess title="ผู้จัดการคลังน้ำมัน" need="fuel_stock:read" />;

  const [depots, candidates] = await Promise.all([
    listDepots(supabase, { includeInactive: true }),
    listKeeperCandidates(supabase),
  ]);
  const candidateIds = new Set(candidates.map((c) => c.id));

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">คลังน้ำมัน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ผู้จัดการคลังน้ำมัน</h1>
          <p className="text-sm text-muted-foreground">เลือกพนักงานเข้าไปอยู่ในแต่ละคลัง พนักงานเหล่านี้จะเห็นเมนูจัดการคลังในแอป</p>
        </div>
        <GuideButton guide="fuelKeepers" />
      </div>

      {depots.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">ยังไม่มีคลัง สร้างคลังได้ที่หน้าตั้งค่า</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {depots.map((d) => (
            <DepotKeepersCard
              key={d.id}
              depot={{ id: d.id, name: d.name, fuelTypeName: d.fuelTypeName, isActive: d.isActive }}
              keepers={d.keeperPersonIds.map((id, i) => ({ id, name: d.keeperNames[i] || "(ไม่ทราบชื่อ)", isCurrent: candidateIds.has(id) }))}
              candidates={candidates}
              canEdit={can.receiptUpdate}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
