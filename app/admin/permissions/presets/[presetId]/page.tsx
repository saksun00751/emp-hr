import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2, CircleOff, Users } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import { ACTIONS, listPermissionPresetGrants, listPermissionPresets } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { Badge } from "@/components/ui/badge";
import { PresetPermissionCell } from "../../preset-permission-cell";
import { ACTION_LABELS, ACTIVE_RESOURCES, RESOURCE_DETAILS } from "../../permission-labels";

export const metadata = { title: "แก้ไขชุดสิทธิ์" };

export default async function PermissionPresetPage({ params }: { params: Promise<{ presetId: string }> }) {
  const presetId = Number((await params).presetId);
  if (!Number.isSafeInteger(presetId) || presetId <= 0) notFound();
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  if (profile.role !== "owner") redirect("/admin");
  const [presets, grants, admins] = await Promise.all([listPermissionPresets(supabase), listPermissionPresetGrants(supabase), listAdmins(supabase)]);
  const preset = presets.find((candidate) => candidate.id === presetId);
  if (!preset) notFound();
  const presetGrants = grants.filter((grant) => grant.preset_id === presetId);
  const assignedCount = admins.filter((admin) => admin.permission_preset_id === presetId).length;
  return <div className="admin-page">
    <div className="admin-page-header gap-5"><div><Link href="/admin/permissions" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary"><ArrowLeft className="size-4" /> กลับไปหน้าชุดสิทธิ์</Link><p className="admin-eyebrow">ชุดสิทธิ์</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{preset.name}</h1><p className="mt-1 text-sm text-muted-foreground">{preset.description ?? "กำหนดสิทธิ์ที่ชุดนี้สามารถใช้งานได้"}</p></div><Badge variant="secondary" className="gap-1.5 self-start"><Users className="size-3.5" /> {assignedCount} ผู้ใช้งาน</Badge></div>
    <div className="space-y-4">{ACTIVE_RESOURCES.map((resource) => {
      const details = RESOURCE_DETAILS[resource];
      const enabled = ACTIONS.filter((action) => presetGrants.find((grant) => grant.resource === resource && grant.action === action)?.granted).length;
      return <section key={resource} className="admin-panel overflow-hidden"><div className="flex flex-col gap-3 border-b border-border bg-muted/35 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">{details.label}</h2><p className="mt-1 text-xs text-muted-foreground">{details.description}</p></div><span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">{enabled ? <CheckCircle2 className="size-4 text-emerald-600" /> : <CircleOff className="size-4" />} เปิด {enabled} จาก {ACTIONS.length}</span></div><div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">{ACTIONS.map((action) => { const granted = presetGrants.find((grant) => grant.resource === resource && grant.action === action)?.granted ?? false; return <div key={action} className="flex items-center justify-between gap-4 px-5 py-4"><div><p className="text-sm font-medium">{ACTION_LABELS[action]}</p><p className="mt-0.5 text-xs text-muted-foreground">{granted ? "อนุญาตแล้ว" : "ยังไม่อนุญาต"}</p></div><PresetPermissionCell presetId={presetId} resource={resource} action={action} granted={granted} /></div>; })}</div></section>;
    })}</div><p className="text-xs text-muted-foreground">การแก้ไขจะมีผลกับผู้ดูแลระบบ {assignedCount} บัญชีที่ใช้ชุดนี้ทันที</p>
  </div>;
}
