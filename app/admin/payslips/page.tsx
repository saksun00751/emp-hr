import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, listForPeriod } from "@/lib/payslips";
import { normalizePayPeriod } from "@/lib/payslip-send";
import { PayslipManager } from "./payslip-manager";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "สลิปเงินเดือน" };

function currentMonth(): string {
  // Bangkok calendar month, as "YYYY-MM".
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).format(new Date());
}

export default async function PayslipsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: rawMonth } = await searchParams;
  let month = currentMonth();
  try {
    if (rawMonth) month = normalizePayPeriod(rawMonth).slice(0, 7);
  } catch {
    // An invalid ?month= falls back to the current month.
  }

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canEdit = canPerform(profile, "employees", "update", grants);

  let rows;
  try {
    rows = await listForPeriod(supabase, month);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return (
        <div className="admin-page">
          <h1 className="text-3xl font-semibold">สลิปเงินเดือน</h1>
          <p>บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลพนักงาน กรุณาขอสิทธิ์ employees:read</p>
        </div>
      );
    }
    throw error;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">เงินเดือน</p>
          <h1 className="text-3xl font-semibold tracking-tight">สลิปเงินเดือน</h1>
          <p className="text-sm text-muted-foreground">
            เลือกเดือน ลากไฟล์สลิปมาวาง แล้วกดส่งให้พนักงานทาง LINE
          </p>
        </div>
        <GuideButton guide="payslips" />
      </div>
      <PayslipManager key={month} month={month} rows={rows} canEdit={canEdit} />
    </div>
  );
}
