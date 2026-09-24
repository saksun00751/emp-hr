import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import type { FuelPermissions } from "./form-options-context";

/** Loads the caller, their fuel grants and a Supabase client for a fuel page. */
export async function fuelPageContext() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const has = (resource: "fuel_stock" | "fuel_records", action: "create" | "read" | "update" | "delete") =>
    canPerform(profile, resource, action, grants);

  const can: FuelPermissions = {
    receiptCreate: has("fuel_stock", "create"),
    receiptUpdate: has("fuel_stock", "update"),
    receiptDelete: has("fuel_stock", "delete"),
    issueCreate: has("fuel_records", "create"),
    issueUpdate: has("fuel_records", "update"),
    issueDelete: has("fuel_records", "delete"),
    transferUpdate: has("fuel_stock", "update"),
    transferDelete: has("fuel_stock", "delete"),
  };

  return {
    supabase,
    can,
    stockRead: has("fuel_stock", "read"),
    recordsRead: has("fuel_records", "read"),
  };
}

export function NoAccess({ title, need }: { title: string; need: string }) {
  return (
    <div className="admin-page">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">
        คุณไม่มีสิทธิ์ดูหน้านี้ กรุณาขอสิทธิ์ <code>{need}</code> จากเจ้าของระบบ
      </p>
    </div>
  );
}
