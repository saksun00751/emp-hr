import { ArrowLeft, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { getReportDefinition, REPORT_DEFINITIONS } from "@/lib/report-catalog";
import { loadReport, MAX_REPORT_DAYS, MAX_REPORT_ROWS, normalizeReportRange } from "@/lib/reports";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

type SearchParams = { [key: string]: string | string[] | undefined };

export function generateStaticParams() {
  return REPORT_DEFINITIONS.map((report) => ({ report: report.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }) {
  const definition = getReportDefinition((await params).report);
  return { title: definition ? `รายงาน${definition.label}` : "รายงาน" };
}

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const definition = getReportDefinition((await params).report);
  if (!definition) notFound();

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canView = canPerform(profile, definition.resource, "read", grants);
  if (!canView) {
    return (
      <div className="admin-page">
        <h1 className="text-3xl font-semibold tracking-tight">รายงาน{definition.label}</h1>
        <p className="text-sm text-muted-foreground">
          คุณไม่มีสิทธิ์ดูรายงานนี้ กรุณาขอสิทธิ์ <code>{definition.resource}:read</code> จากเจ้าของระบบ
        </p>
      </div>
    );
  }

  const today = bangkokDate(new Date());
  const range = normalizeReportRange(await searchParams, today);
  const report = await loadReport(supabase, definition.slug, range);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div>
          <Link href="/admin/reports" className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary">
            <ArrowLeft className="size-4" /> กลับไปศูนย์รายงาน
          </Link>
          <p className="admin-eyebrow">รายงานตามช่วงวันที่</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">รายงาน{definition.label}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{definition.description}</p>
        </div>
        <Button variant="outline" nativeButton={false} render={<Link href={definition.sourceHref} />}>
          {definition.sourceLabel} <ArrowUpRight />
        </Button>
      </div>

      <form key={`${range.from}|${range.to}`} method="get" className="admin-panel flex flex-wrap items-end gap-3 p-4 sm:p-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">ตั้งแต่วันที่</Label>
          <Input id="from" name="from" type="date" defaultValue={range.from} max={today} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">ถึงวันที่</Label>
          <Input id="to" name="to" type="date" defaultValue={range.to} max={today} />
        </div>
        <Button type="submit">แสดงรายงาน</Button>
        <p className="w-full text-xs text-muted-foreground sm:w-auto sm:self-center sm:pb-2">
          เลือกช่วงเวลาได้สูงสุด {MAX_REPORT_DAYS.toLocaleString("th-TH")} วัน
        </p>
      </form>

      <section className="admin-panel grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        {report.metrics.map((metric) => (
          <div key={metric.label} className="flex min-h-28 flex-col justify-between p-5">
            <p className="text-xs text-muted-foreground">{metric.label}</p>
            <div className="mt-4">
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{metric.value}</p>
              {metric.detail && <p className="mt-1 text-xs text-muted-foreground">{metric.detail}</p>}
            </div>
          </div>
        ))}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">รายละเอียดในช่วงที่เลือก</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {range.from} ถึง {range.to} · {report.rows.length.toLocaleString("th-TH")} รายการ
            </p>
          </div>
          {report.truncated && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              แสดง {MAX_REPORT_ROWS.toLocaleString("th-TH")} รายการล่าสุด กรุณาลดช่วงวันที่เพื่อดูข้อมูลทั้งหมด
            </p>
          )}
        </div>

        {report.rows.length ? (
          <div className="admin-panel overflow-x-auto p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  {report.columns.map((column) => (
                    <TableHead key={column.key} className={column.align === "right" ? "text-right" : undefined}>
                      {column.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.rows.map((row, index) => (
                  <TableRow key={`${row.id ?? "report"}-${index}`}>
                    {report.columns.map((column) => (
                      <TableCell key={column.key} className={`${column.align === "right" ? "text-right " : ""}whitespace-nowrap tabular-nums`}>
                        {row[column.key] ?? "—"}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-primary/25 bg-card px-6 py-12 text-center text-sm text-muted-foreground">
            {report.emptyText}
          </div>
        )}
      </section>
    </div>
  );
}
