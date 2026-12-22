import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, listItems, listLookup } from "@/lib/supply-catalog";
import { SuppliesNav } from "../supplies-nav";
import { ItemSection } from "./item-section";
import { LookupSection } from "./lookup-section";

export const metadata = { title: "ตั้งค่าเบิกของ" };

export default async function SupplySettingsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "supplies", "create", grants);
  const canUpdate = canPerform(profile, "supplies", "update", grants);
  const canDelete = canPerform(profile, "supplies", "delete", grants);

  let categories, units, items;
  try {
    [categories, units, items] = await Promise.all([listLookup(supabase, "supply_categories"), listLookup(supabase, "supply_units"), listItems(supabase)]);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">ตั้งค่าเบิกของ</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูการตั้งค่า กรุณาขอสิทธิ์ supplies:read</p></div>;
    }
    throw error;
  }

  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คลังเบิกของ</p>
        <h1 className="text-3xl font-semibold tracking-tight">ตั้งค่าเบิกของ</h1>
        <p className="text-sm text-muted-foreground">ประเภท หน่วยนับ และรายการของที่พนักงานเลือกเบิกในแอป</p>
      </div>
    </div>
    <SuppliesNav current="/admin/supplies/settings" />
    <div className="grid gap-4 lg:grid-cols-2">
      <LookupSection title="ประเภท" table="supply_categories" rows={categories} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
      <LookupSection title="หน่วยนับ" table="supply_units" rows={units} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
    </div>
    <ItemSection items={items} categories={categories} units={units} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
  </div>;
}
