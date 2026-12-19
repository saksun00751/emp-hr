import { ArrowUpRight, ChartNoAxesCombined, Fuel } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { REPORT_DEFINITIONS } from "@/lib/report-catalog";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export const metadata = { title: "รายงาน" };

export default async function ReportsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const reports = REPORT_DEFINITIONS.filter((report) =>
    canPerform(profile, report.resource, "read", grants)
  );
  const canViewFuel =
    canPerform(profile, "fuel_stock", "read", grants) ||
    canPerform(profile, "fuel_records", "read", grants);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">ศูนย์รายงาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">รายงานแยกตามเมนู</h1>
          <p className="text-sm text-muted-foreground">
            เลือกหมวดข้อมูลที่ต้องการตรวจสอบ โดยระบบจะแสดงเฉพาะรายงานที่บัญชีนี้มีสิทธิ์เข้าถึง
          </p>
        </div>
      </div>

      {reports.length || canViewFuel ? (
        <div className="admin-panel divide-y divide-border">
          {reports.map((report) => (
            <ReportLink
              key={report.slug}
              href={`/admin/reports/${report.slug}`}
              label={report.label}
              description={report.description}
            />
          ))}
          {canViewFuel && (
            <ReportLink
              href="/admin/fuel/reports"
              label="คลังน้ำมัน"
              description="รับเข้า จ่ายออก โอนย้าย และยอดคงเหลือรายเดือน"
              fuel
            />
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-primary/25 bg-card px-6 py-12 text-center text-sm text-muted-foreground">
          บัญชีนี้ยังไม่มีสิทธิ์เข้าถึงรายงาน
        </div>
      )}
    </div>
  );
}

function ReportLink({
  href,
  label,
  description,
  fuel = false,
}: {
  href: string;
  label: string;
  description: string;
  fuel?: boolean;
}) {
  const Icon = fuel ? Fuel : ChartNoAxesCombined;
  return (
    <Link
      href={href}
      className="group flex items-center gap-4 p-5 transition hover:bg-secondary/40 sm:px-6"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
        <Icon className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">{description}</span>
      </span>
      <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
    </Link>
  );
}
