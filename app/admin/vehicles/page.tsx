import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listVehicles, PermissionDeniedError } from "@/lib/vehicles";
import { listEmployees } from "@/lib/employees";
import { signedVehiclePhotoUrls } from "@/lib/vehicle-photos";
import { listAllCatalogs, type VehicleCatalogs } from "@/lib/vehicle-catalog";
import { Button } from "@/components/ui/button";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateVehicleForm } from "./create-vehicle-form";
import { VehicleRow } from "./vehicle-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "รถบริษัท",
};

export default async function VehiclesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "vehicles", "create", grants);
  const canUpdate = canPerform(profile, "vehicles", "update", grants);
  const canDelete = canPerform(profile, "vehicles", "delete", grants);

  let vehicles;
  try {
    vehicles = await listVehicles(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">รถบริษัท</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลรถบริษัท กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>vehicles:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  // Best-effort: the assignment picker needs a name list, but a caller
  // managing Vehicles isn't guaranteed employees:read — degrade to an
  // empty picker (assign-by-name unavailable) rather than failing the page.
  let employees: { id: string; name: string }[] = [];
  try {
    employees = (await listEmployees(supabase)).map((employee) => ({
      id: employee.id,
      name: employee.name,
    }));
  } catch {
    employees = [];
  }

  // Best-effort like the employees list: a catalog failure must not take
  // down the whole page — the forms just get empty dropdowns.
  let catalogs: VehicleCatalogs = { types: [], brands: [], models: [] };
  try {
    catalogs = await listAllCatalogs(supabase);
  } catch {
    catalogs = { types: [], brands: [], models: [] };
  }

  // Best-effort too: a storage failure only costs the pictures.
  let photoUrls = new Map<string, string>();
  try {
    photoUrls = await signedVehiclePhotoUrls(vehicles.map((vehicle) => vehicle.photoPath));
  } catch {
    photoUrls = new Map();
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">ทรัพย์สิน</p>
          <h1 className="text-3xl font-semibold tracking-tight">รถบริษัท</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            จัดการรถของบริษัทและการผูกรถกับพนักงาน
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/vehicles/catalog" />}>
            จัดการประเภท/ยี่ห้อ/รุ่น
          </Button>
          {canCreate && <CreateVehicleForm catalogs={catalogs} />}
        </div>
        <GuideButton guide="vehicles" />
      </div>

      {vehicles.length === 0 ? (
        <p className="admin-empty">ยังไม่มีรถ</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {vehicles.map((vehicle) => (
            <VehicleRow
              key={vehicle.id}
              vehicle={vehicle}
              photoUrl={vehicle.photoPath ? photoUrls.get(vehicle.photoPath) : undefined}
              employees={employees}
              canUpdate={canUpdate}
              canDelete={canDelete}
              catalogs={catalogs}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
