import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listWorksites, PermissionDeniedError } from "@/lib/worksites";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateWorksiteForm } from "./create-worksite-form";
import { WorksiteRow } from "./worksite-row";

export const metadata = {
  title: "ไซต์งาน",
};

export default async function WorksitesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "worksites", "create", grants);
  const canUpdate = canPerform(profile, "worksites", "update", grants);
  const canDelete = canPerform(profile, "worksites", "delete", grants);

  let worksites;
  try {
    worksites = await listWorksites(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ไซต์งาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลไซต์งาน กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>worksites:read</code> ในหน้าสิทธิ์การเข้าถึง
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
          <p className="admin-eyebrow">ไซต์งาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ไซต์งาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ตำแหน่งและรัศมีสำหรับ Check-in/Check-out (ใช้งานจริงผ่าน External App)
          </p>
        </div>
        {canCreate && <CreateWorksiteForm />}
      </div>

      {worksites.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">ยังไม่มีไซต์งาน</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {worksites.map((worksite) => (
            <WorksiteRow
              key={worksite.id}
              worksite={worksite}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
