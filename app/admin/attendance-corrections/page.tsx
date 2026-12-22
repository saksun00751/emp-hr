import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import {
  CORRECTION_STATUSES, CORRECTION_STATUS_LABELS, PermissionDeniedError, countCorrectionsByStatus, listAllCorrections,
  type CorrectionStatus,
} from "@/lib/attendance-corrections";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CorrectionRow } from "./correction-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "ขอลงเวลาย้อนหลัง" };

export default async function AttendanceCorrectionsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: rawStatus } = await searchParams;
  const status: CorrectionStatus | null = rawStatus === "all" ? null
    : (CORRECTION_STATUSES as readonly string[]).includes(rawStatus ?? "") ? rawStatus as CorrectionStatus : "pending";
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canDecide = canPerform(profile, "attendance_corrections", "update", grants);

  let requests, counts;
  try {
    [requests, counts] = await Promise.all([listAllCorrections(supabase, status), countCorrectionsByStatus(supabase)]);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">ขอลงเวลาย้อนหลัง</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูคำขอ กรุณาขอสิทธิ์ attendance_corrections:read</p></div>;
    }
    throw error;
  }

  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-sm transition ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`;
  const total = CORRECTION_STATUSES.reduce((sum, key) => sum + counts[key], 0);
  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คำขอจากแอปพนักงาน</p>
        <h1 className="text-3xl font-semibold tracking-tight">ขอลงเวลาย้อนหลัง</h1>
        <p className="text-sm text-muted-foreground">
          พนักงานแจ้งวัน ไซต์งาน รูป และเหตุผล — ผู้ดูแลเป็นคนเลือกเวลาเข้างานและเลิกงานเมื่ออนุมัติ ระบบจะสร้างบันทึกเวลาให้ทันที
        </p>
      </div>
      <GuideButton guide="attendanceCorrections" />
    </div>
    <div className="flex flex-wrap gap-2" aria-label="กรองตามสถานะ">
      <Link href="/admin/attendance-corrections?status=all" className={chip(!status)}>ทั้งหมด ({total})</Link>
      {CORRECTION_STATUSES.map((key) => <Link key={key} href={`/admin/attendance-corrections?status=${key}`} className={chip(status === key)}>{CORRECTION_STATUS_LABELS[key]} ({counts[key]})</Link>)}
    </div>
    {requests.length === 0 ? <p className="admin-empty">ไม่มีคำขอตามสถานะที่เลือก</p> :
      <div className="space-y-4">{requests.map((request) => <CorrectionRow key={request.id} request={request} canDecide={canDecide} />)}</div>}
  </div>;
}
