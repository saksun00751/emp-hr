import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listYearBalances } from "@/lib/leave-balances";
import { bangkokToday, RULES_FROM_YEAR } from "@/lib/leave-quota";
import { listAllLeaveTypes, PermissionDeniedError } from "@/lib/leave-types";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { BalanceTable } from "./balance-table";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "โควตาพนักงาน",
};

export default async function LeaveBalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) {
    redirect("/login");
  }

  const today = bangkokToday();
  const currentYear = Number(today.slice(0, 4));
  const firstYear = RULES_FROM_YEAR - 1;
  const years = Array.from({ length: currentYear + 2 - firstYear }, (_, i) => firstYear + i);
  const requested = Number((await searchParams).year);
  const year = years.includes(requested) ? requested : currentYear;

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "leave", "update", grants);

  let types;
  let employees;
  try {
    types = (await listAllLeaveTypes(supabase)).filter((type) => type.isActive);
    employees = await listYearBalances(supabase, year);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">โควตาพนักงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูโควตาการลา กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>leave:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  const withoutRules = types.filter((type) => type.tiers.length === 0);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">
            <Link href="/admin/leave" className="hover:underline">การลางาน</Link> / โควตาพนักงาน
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">โควตาพนักงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">ตัวเลขคือ คงเหลือ / สิทธิ์ทั้งหมดของปี (วัน)</p>
        </div>
        <form key={year} method="get" className="flex items-center gap-2">
          <NativeSelect name="year" defaultValue={year} aria-label="ปี" className="w-32">
            {years.map((y) => (
              <NativeSelectOption key={y} value={y}>ปี {y}</NativeSelectOption>
            ))}
          </NativeSelect>
          <Button type="submit" variant="outline">ดู</Button>
        </form>
        <GuideButton guide="leaveBalances" />
      </div>

      {year >= RULES_FROM_YEAR && withoutRules.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {withoutRules.map((type) => type.name).join(", ")} ยังไม่ได้ตั้งสิทธิ์ พนักงานจะได้ 0 วัน —{" "}
          <Link href="/admin/leave/types" className="underline">ตั้งสิทธิ์</Link>
        </p>
      )}

      <BalanceTable key={year} year={year} today={today} employees={employees} types={types} canUpdate={canUpdate} />
    </div>
  );
}
