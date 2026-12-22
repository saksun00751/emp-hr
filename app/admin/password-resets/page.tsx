import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, RESET_STATUSES, RESET_STATUS_LABELS, countPasswordResetsByStatus, listPasswordResets, type ResetStatus } from "@/lib/password-resets";
import { ResetRow } from "./reset-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "คำขอรีเซ็ตรหัสผ่าน" };

export default async function PasswordResetsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: rawStatus } = await searchParams;
  const status: ResetStatus | null = rawStatus === "all" ? null
    : (RESET_STATUSES as readonly string[]).includes(rawStatus ?? "") ? rawStatus as ResetStatus : "pending";
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canDecide = canPerform(profile, "employees", "update", grants);

  let requests, counts;
  try {
    [requests, counts] = await Promise.all([listPasswordResets(supabase, status), countPasswordResetsByStatus(supabase)]);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">คำขอรีเซ็ตรหัสผ่าน</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูคำขอรีเซ็ตรหัสผ่าน กรุณาขอสิทธิ์ employees:update</p></div>;
    }
    throw error;
  }

  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-sm transition ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`;
  const total = RESET_STATUSES.reduce((sum, key) => sum + counts[key], 0);
  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คำขอจากแอปพนักงาน</p>
        <h1 className="text-3xl font-semibold tracking-tight">คำขอรีเซ็ตรหัสผ่าน</h1>
        <p className="text-sm text-muted-foreground">พนักงานที่เข้าแอปไม่ได้แจ้งลืมรหัสผ่านมาที่นี่ ตั้งรหัสผ่านชั่วคราวแล้วแจ้งพนักงานโดยตรง พนักงานจะถูกบังคับให้ตั้งรหัสใหม่หลังเข้าสู่ระบบ</p>
      </div>
      <GuideButton guide="passwordResets" />
    </div>
    <div className="flex flex-wrap gap-2" aria-label="กรองตามสถานะ">
      <Link href="/admin/password-resets?status=all" className={chip(!status)}>ทั้งหมด ({total})</Link>
      {RESET_STATUSES.map((key) => <Link key={key} href={`/admin/password-resets?status=${key}`} className={chip(status === key)}>{RESET_STATUS_LABELS[key]} ({counts[key]})</Link>)}
    </div>
    {requests.length === 0 ? <p className="admin-empty">ไม่มีคำขอตามสถานะที่เลือก</p> :
      <div className="space-y-4">{requests.map((request) => <ResetRow key={request.id} request={request} canDecide={canDecide} />)}</div>}
  </div>;
}
