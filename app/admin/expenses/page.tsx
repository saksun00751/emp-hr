import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { listAllExpenseCategories } from "@/lib/expense-categories";
import {
  PermissionDeniedError,
  EXPENSE_STATUSES,
  EXPENSE_STATUS_LABELS,
  countExpensesByStatus,
  listAllExpenses,
  type ExpenseStatus,
} from "@/lib/expenses";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { ExpenseRow } from "./expense-row";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "เบิกค่าใช้จ่าย",
};

type Params = { [key: string]: string | string[] | undefined };

function pick(params: Params, key: string): string | null {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value) || null;
}

function href(current: { status: string | null; type: string | null }, change: Partial<typeof current>) {
  const next = { ...current, ...change };
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(next)) if (value) query.set(key, value);
  const qs = query.toString();
  return qs ? `/admin/expenses?${qs}` : "/admin/expenses";
}

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const statusParam = pick(params, "status");
  const typeParam = pick(params, "type");
  // The work queue is the pending requests; "ทั้งหมด" is `status=all`.
  const status: ExpenseStatus | null = statusParam === "all"
    ? null
    : (EXPENSE_STATUSES as readonly string[]).includes(statusParam ?? "") ? (statusParam as ExpenseStatus) : "pending";
  const current = { status: status ?? "all", type: typeParam };

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canDecide = canPerform(profile, "expenses", "update", grants);

  let requests, counts, types;
  try {
    [requests, counts, types] = await Promise.all([
      listAllExpenses(supabase, { status, categoryId: typeParam }),
      countExpensesByStatus(supabase),
      listAllExpenseCategories(supabase),
    ]);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">เบิกค่าใช้จ่าย</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูรายการเบิก กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>expenses:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  const total = EXPENSE_STATUSES.reduce((sum, s) => sum + counts[s], 0);
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm transition ${active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`;

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">เบิกค่าใช้จ่าย</p>
          <h1 className="text-3xl font-semibold tracking-tight">รายการเบิกค่าใช้จ่าย</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">พนักงานส่งรายการเบิกค่าใช้จ่ายพร้อมรูปหลักฐานจากแอป พิจารณาอนุมัติหรือไม่อนุมัติได้ที่นี่</p>
        </div>
        <Button variant="outline" nativeButton={false} render={<Link href="/admin/expenses/categories" />}>
          หมวดค่าใช้จ่าย
        </Button>
        <GuideButton guide="expenses" />
      </div>

      <div className="flex flex-wrap gap-2" aria-label="กรองตามสถานะ">
        <Link href={href(current, { status: "all" })} className={chip(!status)}>ทั้งหมด ({total})</Link>
        {EXPENSE_STATUSES.map((s) => (
          <Link key={s} href={href(current, { status: s })} className={chip(status === s)}>
            {EXPENSE_STATUS_LABELS[s]} ({counts[s]})
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-sm" aria-label="กรองตามประเภท">
        <Link href={href(current, { type: null })} className={chip(!typeParam)}>ทุกประเภท</Link>
        {types.map((t) => (
          <Link key={t.id} href={href(current, { type: t.id })} className={chip(typeParam === t.id)}>{t.name}</Link>
        ))}
      </div>

      {requests.length === 0 ? (
        <p className="admin-empty">ไม่มีคำขอตามเงื่อนไขที่เลือก</p>
      ) : (
        <div className="admin-panel overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>เลขที่</TableHead>
                <TableHead>วันที่ใช้จ่าย</TableHead>
                <TableHead>ผู้ขอ</TableHead>
                <TableHead>ประเภท</TableHead>
                <TableHead>รายละเอียด</TableHead>
                <TableHead className="text-right">จำนวนเงิน</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead className="sr-only">จัดการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.map((request) => (
                <ExpenseRow key={request.id} request={request} canDecide={canDecide} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
