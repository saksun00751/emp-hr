import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CheckCircle2, KeyRound, Layers3, ShieldCheck } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import { ACTIONS, listPermissionPresetGrants, listPermissionPresets } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { Badge } from "@/components/ui/badge";
import { ACTIVE_RESOURCES } from "./permission-labels";
import { CreatePresetForm } from "./create-preset-form";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "สิทธิ์การเข้าถึง",
};

/**
 * Owner-only Admin directory for permission management. The matrix for a
 * single Admin lives at `/admin/permissions/[adminId]`, keeping this page
 * scannable as the number of modules grows.
 *
 * Per ADR-0003's sibling decision (CONTEXT.md's Permission Matrix
 * definition), this is Owner-exclusive: the redirect below is a UX
 * nicety only — the real gate is `lib/permissions.ts`'s `requireOwner`
 * and, at the database layer, the `permission_grants_owner_*` RLS
 * policies (see lib/permissions.ts's docstring and
 * tests/integration/permissions.test.ts).
 *
 * A freshly created Admin (ticket 04) has no rows in `permission_grants`
 * yet — `listPermissionMatrix` simply doesn't return any for them, and
 * `hasPermission` treats that absence as `false`, so every cell for that
 * Admin renders as "not granted" rather than the page erroring.
 */
export default async function PermissionsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (profile.role !== "owner") {
    redirect("/admin");
  }

  const [admins, presets, presetGrants] = await Promise.all([
    listAdmins(supabase),
    listPermissionPresets(supabase),
    listPermissionPresetGrants(supabase),
  ]);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">การกำกับดูแล</p>
          <h1 className="text-3xl font-semibold tracking-tight">สิทธิ์การเข้าถึง</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
          สร้างชุดสิทธิ์ตามหน้าที่ แล้วกำหนดให้ผู้ดูแลระบบแต่ละคน
        </p></div>
        <CreatePresetForm />
        <GuideButton guide="permissions" />
      </div>

      <section>
        <div className="mb-3"><h2 className="font-semibold">ชุดสิทธิ์</h2><p className="mt-1 text-xs text-muted-foreground">แก้ไขครั้งเดียว มีผลกับผู้ดูแลระบบทุกคนที่ใช้ชุดนี้</p></div>
        <div className="admin-panel divide-y divide-border overflow-hidden">
          {presets.map((preset) => {
            const enabled = presetGrants.filter((grant) => grant.preset_id === preset.id && grant.granted && ACTIVE_RESOURCES.includes(grant.resource as (typeof ACTIVE_RESOURCES)[number])).length;
            const assigned = admins.filter((admin) => admin.permission_preset_id === preset.id).length;
            return <Link key={preset.id} href={`/admin/permissions/presets/${preset.id}`} className="group grid gap-3 px-5 py-4 transition hover:bg-secondary/40 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
              <div className="flex min-w-0 items-center gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Layers3 className="size-5" /></span><div className="min-w-0"><p className="font-semibold">{preset.name}</p><p className="truncate text-xs text-muted-foreground">{preset.description ?? "ยังไม่มีคำอธิบาย"}</p></div></div>
              <div className="flex flex-wrap gap-2"><Badge variant="secondary">{enabled}/{ACTIVE_RESOURCES.length * ACTIONS.length} สิทธิ์</Badge><Badge variant="outline">{assigned} ผู้ใช้งาน</Badge></div>
              <ArrowRight className="hidden size-5 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-primary sm:block" />
            </Link>;
          })}
        </div>
      </section>

      <section>
      <div className="mb-3"><h2 className="font-semibold">ผู้ดูแลระบบ</h2><p className="mt-1 text-xs text-muted-foreground">เลือกบัญชีเพื่อกำหนดชุดสิทธิ์</p></div>
      {admins.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          ยังไม่มีบัญชีผู้ดูแลระบบ — กรุณาสร้างจากหน้า{" "}
          <span className="font-medium">จัดการผู้ดูแลระบบ</span> ก่อน
        </p>
      ) : (
        <div className="admin-panel divide-y divide-border overflow-hidden">
          <div className="flex items-center justify-between bg-muted/45 px-5 py-3 text-xs text-muted-foreground">
            <span>{admins.length} บัญชีผู้ดูแลระบบ</span>
            <span>{presets.length} ชุดสิทธิ์</span>
          </div>
          <ul className="divide-y divide-border">
            {admins.map((admin) => {
              const preset = presets.find((candidate) => candidate.id === admin.permission_preset_id);

              return (
                <li key={admin.id}>
                  <Link
                    href={`/admin/permissions/${admin.id}`}
                    className="group grid gap-4 px-5 py-5 transition-colors hover:bg-secondary/40 focus-visible:bg-secondary/40 focus-visible:outline-none sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <ShieldCheck className="size-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">{admin.display_name}</p>
                        <p className="truncate text-sm text-muted-foreground">@{admin.username}{admin.contact_phone ? ` · ${admin.contact_phone}` : ""}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <Badge variant="secondary" className="gap-1.5">
                        <CheckCircle2 className="size-3.5" aria-hidden="true" />
                        {preset?.name ?? "ยังไม่ได้กำหนดชุดสิทธิ์"}
                      </Badge>
                      {!admin.is_active && <Badge className="bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">ปิดใช้งาน</Badge>}
                      {admin.must_change_password && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"><KeyRound className="size-3" /> รอเปลี่ยนรหัสผ่าน</Badge>}
                    </div>
                    <ArrowRight className="hidden size-5 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-primary sm:block" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      </section>
    </div>
  );
}
