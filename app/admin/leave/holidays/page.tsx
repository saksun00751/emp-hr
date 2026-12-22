import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listHolidays, PermissionDeniedError } from "@/lib/holidays";
import { bangkokToday } from "@/lib/leave-quota";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { HolidayList } from "./holiday-list";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "วันหยุด",
};

export default async function HolidaysPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) {
    redirect("/login");
  }

  const currentYear = Number(bangkokToday().slice(0, 4));
  const years = [currentYear - 1, currentYear, currentYear + 1];
  const requested = Number((await searchParams).year);
  const year = years.includes(requested) ? requested : currentYear;

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "leave", "update", grants);

  let holidays;
  try {
    holidays = await listHolidays(supabase, year);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">วันหยุด</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูวันหยุด กรุณาขอให้เจ้าของระบบให้สิทธิ์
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
          <p className="admin-eyebrow">
            <Link href="/admin/leave" className="hover:underline">การลางาน</Link> / วันหยุด
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">วันหยุดบริษัท</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            วันที่เปิดไว้และวันอาทิตย์ไม่หักโควตาลา มีผลกับคำขอที่ยื่นหลังจากเปลี่ยน
          </p>
        </div>
        <form key={year} method="get" className="flex items-center gap-2">
          <NativeSelect name="year" defaultValue={year} aria-label="ปี" className="w-32">
            {years.map((y) => (
              <NativeSelectOption key={y} value={y}>ปี {y}</NativeSelectOption>
            ))}
          </NativeSelect>
          <Button type="submit" variant="outline">ดู</Button>
        </form>
        <GuideButton guide="leaveHolidays" />
      </div>
      <HolidayList key={year} year={year} holidays={holidays} canUpdate={canUpdate} />
    </div>
  );
}
