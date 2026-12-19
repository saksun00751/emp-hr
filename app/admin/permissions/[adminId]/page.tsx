import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Layers3, ShieldCheck } from "lucide-react";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import { listPermissionPresets } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { Badge } from "@/components/ui/badge";
import { AssignPresetForm } from "../assign-preset-form";

export const metadata = { title: "รายละเอียดสิทธิ์ผู้ดูแลระบบ" };

export default async function AdminPermissionPage({
  params,
}: {
  params: Promise<{ adminId: string }>;
}) {
  const { adminId } = await params;
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) redirect("/login");
  if (profile.role !== "owner") redirect("/admin");

  const [admins, presets] = await Promise.all([
    listAdmins(supabase),
    listPermissionPresets(supabase),
  ]);
  const admin = admins.find((candidate) => candidate.id === adminId);
  if (!admin) notFound();

  const currentPreset = presets.find((preset) => preset.id === admin.permission_preset_id);

  return (
    <div className="admin-page">
      <div className="admin-page-header gap-5">
        <div>
          <Link href="/admin/permissions" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary">
            <ArrowLeft className="size-4" aria-hidden="true" /> กลับไปยังรายชื่อผู้ดูแลระบบ
          </Link>
          <p className="admin-eyebrow">สิทธิ์รายบุคคล</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{admin.display_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">@{admin.username}{admin.contact_phone ? ` · ${admin.contact_phone}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <Badge variant="secondary" className="gap-1.5"><ShieldCheck className="size-3.5" /> {currentPreset?.name ?? "ยังไม่มีชุดสิทธิ์"}</Badge>
          <Badge className={admin.is_active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"}>
            {admin.is_active ? "บัญชีใช้งานอยู่" : "บัญชีปิดใช้งาน"}
          </Badge>
        </div>
      </div>

      <section className="admin-panel overflow-hidden">
        <div className="border-b border-border bg-muted/35 px-5 py-4"><div className="flex items-center gap-2"><Layers3 className="size-5 text-primary" /><h2 className="font-semibold">กำหนดชุดสิทธิ์</h2></div><p className="mt-1 text-xs text-muted-foreground">ผู้ดูแลระบบหนึ่งบัญชีใช้ได้หนึ่งชุดสิทธิ์ การเปลี่ยนชุดจะแทนที่สิทธิ์เดิมทั้งหมด</p></div>
        <div className="p-5"><AssignPresetForm adminId={admin.id} currentPresetId={admin.permission_preset_id} presets={presets} />{currentPreset?.description && <p className="mt-3 text-xs text-muted-foreground">{currentPreset.description}</p>}</div>
      </section>
    </div>
  );
}
