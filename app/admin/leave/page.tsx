import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getCurrentProfile } from "@/lib/auth";
import { listPendingRequests, PermissionDeniedError } from "@/lib/leave";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { LeaveRequestRow } from "./leave-request-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "การลางาน",
};

export default async function LeavePage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canDecide = canPerform(profile, "leave", "update", grants);

  let requests;
  try {
    requests = await listPendingRequests(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">การลางาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูคำขอลา กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>leave:read</code> ในหน้าสิทธิ์การเข้าถึง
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
          <p className="admin-eyebrow">การลางาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">คำขอลาที่รออนุมัติ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            อนุมัติจะหักโควตาวันลาคงเหลือของพนักงานโดยอัตโนมัติ
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/leave/balances" />}>
            โควตาพนักงาน
          </Button>
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/leave/types" />}>
            ประเภทการลา
          </Button>
        </div>
        <GuideButton guide="leave" />
      </div>

      {requests.length === 0 ? (
        <p className="admin-empty">ไม่มีคำขอลาที่รออนุมัติ</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {requests.map((request) => (
            <LeaveRequestRow key={request.id} request={request} canDecide={canDecide} />
          ))}
        </ul>
      )}
    </div>
  );
}
