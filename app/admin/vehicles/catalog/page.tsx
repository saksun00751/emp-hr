import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAllCatalogs, PermissionDeniedError } from "@/lib/vehicle-catalog";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CatalogSection } from "./catalog-section";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "ประเภท ยี่ห้อ และรุ่นรถ",
};

export default async function VehicleCatalogPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "vehicles", "create", grants);
  const canUpdate = canPerform(profile, "vehicles", "update", grants);

  let catalogs;
  try {
    catalogs = await listAllCatalogs(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ประเภท ยี่ห้อ และรุ่นรถ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลรถบริษัท กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>vehicles:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">
            <Link href="/admin/vehicles" className="hover:underline">รถบริษัท</Link> / ประเภท ยี่ห้อ และรุ่น
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">ประเภท ยี่ห้อ และรุ่นรถ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            รายการที่ใช้เลือกตอนเพิ่มหรือแก้ไขรถ ปิดใช้งานเพื่อซ่อนจากตัวเลือก (รถที่ใช้อยู่จะไม่ถูกกระทบ)
          </p>
        </div>
        <GuideButton guide="vehicleCatalog" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <CatalogSection
          kind="type"
          title="ประเภทรถ"
          items={catalogs.types}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
        <CatalogSection
          kind="brand"
          title="ยี่ห้อรถ"
          items={catalogs.brands}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
        <CatalogSection
          kind="model"
          title="รุ่นรถ"
          items={catalogs.models}
          brands={catalogs.brands}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
      </div>
    </div>
  );
}
