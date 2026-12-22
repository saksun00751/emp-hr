import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, SUPPLY_STATUSES, SUPPLY_STATUS_LABELS, countSuppliesByStatus, listAllSupplies, listIssuePeople, type SupplyStatus } from "@/lib/supplies";
import { getSupplySummary, listItems } from "@/lib/supply-catalog";
import { IssueDialog } from "./issue-dialog";
import { SuppliesNav } from "./supplies-nav";
import { SupplySummaryStrip } from "./supply-summary";
import { SupplyRow } from "./supply-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "เบิกของ" };

export default async function SuppliesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: rawStatus } = await searchParams;
  const status: SupplyStatus | null = rawStatus === "all" ? null
    : (SUPPLY_STATUSES as readonly string[]).includes(rawStatus ?? "") ? rawStatus as SupplyStatus : "pending";
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canDecide = canPerform(profile, "supplies", "update", grants);
  const canIssue = canDecide;

  let requests, counts, summary;
  try {
    [requests, counts, summary] = await Promise.all([listAllSupplies(supabase, status), countSuppliesByStatus(supabase), getSupplySummary(supabase)]);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">เบิกของ</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูคำขอเบิกของ กรุณาขอสิทธิ์ supplies:read</p></div>;
    }
    throw error;
  }
  const issueItems = canIssue ? (await listItems(supabase)).filter((item) => item.isActive) : [];
  const issuePeople = canIssue ? await listIssuePeople(supabase) : [];

  const chip = (active: boolean) => `rounded-full border px-3 py-1 text-sm transition ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`;
  const total = SUPPLY_STATUSES.reduce((sum, key) => sum + counts[key], 0);
  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คำขอจากแอปพนักงาน</p>
        <h1 className="text-3xl font-semibold tracking-tight">เบิกของ</h1>
        <p className="text-sm text-muted-foreground">กด “อนุมัติ” เพื่ออนุมัติตามที่ขอและตัดสต็อกทันที หรือ “แก้จำนวน” เพื่อลดจำนวนก่อนอนุมัติ</p>
      </div>
      {canIssue && <IssueDialog people={issuePeople} items={issueItems.map((item) => ({ id: item.id, name: item.name, unitName: item.unitName, balance: item.balance }))} />}
      <GuideButton guide="supplies" />
    </div>
    <SuppliesNav current="/admin/supplies" />
    <SupplySummaryStrip summary={summary} />
    <div className="flex flex-wrap gap-2" aria-label="กรองตามสถานะ">
      <Link href="/admin/supplies?status=all" className={chip(!status)}>ทั้งหมด ({total})</Link>
      {SUPPLY_STATUSES.map((key) => <Link key={key} href={`/admin/supplies?status=${key}`} className={chip(status === key)}>{SUPPLY_STATUS_LABELS[key]} ({counts[key]})</Link>)}
    </div>
    {requests.length === 0 ? <p className="admin-empty">ไม่มีคำขอตามสถานะที่เลือก</p> :
      <div className="space-y-3">{requests.map((request) => <SupplyRow key={request.id} request={request} canDecide={canDecide} />)}</div>}
  </div>;
}
