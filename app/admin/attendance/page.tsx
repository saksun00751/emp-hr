import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import {
  MAX_RANGE_DAYS,
  MAX_ROWS,
  PermissionDeniedError,
  formatHoursMinutes,
  isoToBangkokLocal,
  listAttendance,
  listAttendanceFilterOptions,
  normalizeAttendanceFilter,
  summarizeAttendance,
  type AdminAttendanceRow,
  type AttendanceFilter,
} from "@/lib/attendance-admin";
import { bangkokDate } from "@/lib/attendance-geo";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { AttendancePhoto } from "./attendance-photo";
import { AttendanceRowActions } from "./attendance-row-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "เวลาเข้า-ออกงาน",
};

const timeFormat = new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false });
const dateFormat = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "2-digit" });

function formatDate(yyyyMmDd: string) {
  return dateFormat.format(new Date(`${yyyyMmDd}T00:00:00Z`));
}

function mapUrl(lat: number, lng: number) {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

function filterHref(base: AttendanceFilter, patch: Partial<AttendanceFilter>) {
  const f = { ...base, ...patch };
  const params = new URLSearchParams({ from: f.from, to: f.to });
  if (f.personId) params.set("person", f.personId);
  if (f.worksiteId) params.set("worksite", f.worksiteId);
  if (f.status !== "all") params.set("status", f.status);
  return `/admin/attendance?${params.toString()}`;
}

function shiftDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "employees", "update", grants);
  const canDelete = canPerform(profile, "employees", "delete", grants);
  const showActions = canUpdate || canDelete;
  const nowLocal = isoToBangkokLocal(new Date().toISOString());

  const today = bangkokDate(new Date());
  const filter = normalizeAttendanceFilter(await searchParams, today);

  let result;
  let options;
  try {
    [result, options] = await Promise.all([listAttendance(supabase, filter), listAttendanceFilterOptions(supabase)]);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">เวลาเข้า-ออกงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูเวลาเข้า-ออกงาน กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>employees:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  const { rows, truncated } = result;
  const summary = summarizeAttendance(rows);
  const quickRanges = [
    { label: "วันนี้", from: today, to: today },
    { label: "7 วันล่าสุด", from: shiftDays(today, -6), to: today },
    { label: "เดือนนี้", from: `${today.slice(0, 8)}01`, to: today },
  ];

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">พนักงาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">เวลาเข้า-ออกงาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            บันทึกจากแอปพนักงาน ตรวจรัศมีกับไซต์ประจำของแต่ละคน · เวลาตามเขตเวลากรุงเทพฯ
          </p>
        </div>
        <GuideButton guide="attendance" />
      </div>

      <form key={JSON.stringify(filter)} method="get" className="admin-panel flex flex-wrap items-end gap-3 p-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="from">ตั้งแต่วันที่</Label>
          <Input id="from" name="from" type="date" defaultValue={filter.from} max={today} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="to">ถึงวันที่</Label>
          <Input id="to" name="to" type="date" defaultValue={filter.to} max={today} />
        </div>
        <div className="flex min-w-48 flex-col gap-1">
          <Label htmlFor="person">พนักงาน</Label>
          <NativeSelect id="person" name="person" defaultValue={filter.personId ?? ""}>
            <NativeSelectOption value="">ทุกคน</NativeSelectOption>
            {options.employees.map((e) => (
              <NativeSelectOption key={e.id} value={e.id}>{e.name}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex min-w-40 flex-col gap-1">
          <Label htmlFor="worksite">ไซต์งาน</Label>
          <NativeSelect id="worksite" name="worksite" defaultValue={filter.worksiteId ?? ""}>
            <NativeSelectOption value="">ทุกไซต์</NativeSelectOption>
            {options.worksites.map((w) => (
              <NativeSelectOption key={w.id} value={w.id}>
                {w.name}{w.isActive ? "" : " (ปิดใช้งาน)"}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex min-w-40 flex-col gap-1">
          <Label htmlFor="status">สถานะ</Label>
          <NativeSelect id="status" name="status" defaultValue={filter.status}>
            <NativeSelectOption value="all">ทั้งหมด</NativeSelectOption>
            <NativeSelectOption value="open">ยังไม่เลิกงาน</NativeSelectOption>
            <NativeSelectOption value="closed">เลิกงานแล้ว</NativeSelectOption>
            <NativeSelectOption value="out_of_radius">นอกรัศมี</NativeSelectOption>
          </NativeSelect>
        </div>
        <Button type="submit">กรอง</Button>
        <div className="flex w-full flex-wrap gap-2 text-sm">
          {quickRanges.map((r) => (
            <Link
              key={r.label}
              href={filterHref(filter, { from: r.from, to: r.to })}
              className="rounded-md border px-2.5 py-1 hover:bg-muted"
              aria-current={filter.from === r.from && filter.to === r.to ? "true" : undefined}
            >
              {r.label}
            </Link>
          ))}
          <span className="self-center text-xs text-muted-foreground">ช่วงวันที่สูงสุด {MAX_RANGE_DAYS} วัน</span>
        </div>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <SummaryCard label="รายการ" value={summary.records.toLocaleString("th-TH")} />
        <SummaryCard label="พนักงาน" value={summary.employees.toLocaleString("th-TH")} />
        <SummaryCard label="ยังไม่เลิกงาน" value={summary.open.toLocaleString("th-TH")} tone={summary.open > 0 ? "warn" : undefined} />
        <SummaryCard label="ชั่วโมงรวม" value={formatHoursMinutes(summary.totalMinutes)} />
        <SummaryCard label="นอกรัศมี" value={summary.outOfRadius.toLocaleString("th-TH")} tone={summary.outOfRadius > 0 ? "bad" : undefined} />
      </div>

      {truncated && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          แสดง {MAX_ROWS.toLocaleString("th-TH")} รายการล่าสุดเท่านั้น — กรุณาจำกัดช่วงวันที่หรือเลือกพนักงาน
        </p>
      )}

      {rows.length === 0 ? (
        <p className="admin-empty">ไม่มีบันทึกเข้า-ออกงานในช่วงที่เลือก</p>
      ) : (
        <div className="admin-panel overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>วันที่</TableHead>
                <TableHead>พนักงาน</TableHead>
                <TableHead>ไซต์งาน</TableHead>
                <TableHead>เข้างาน</TableHead>
                <TableHead>เลิกงาน</TableHead>
                <TableHead className="text-right">ชั่วโมง</TableHead>
                {showActions && <TableHead className="sr-only">จัดการ</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <AttendanceTableRow
                  key={r.id}
                  row={r}
                  filter={filter}
                  actions={
                    showActions ? (
                      <AttendanceRowActions
                        record={{
                          id: r.id,
                          personName: r.personName || "พนักงาน",
                          dateLabel: formatDate(r.workDate),
                          clockInLocal: isoToBangkokLocal(r.clockInAt),
                          clockOutLocal: r.clockOutAt ? isoToBangkokLocal(r.clockOutAt) : null,
                          timesLabel: `${timeFormat.format(new Date(r.clockInAt))} – ${r.clockOutAt ? timeFormat.format(new Date(r.clockOutAt)) : "ยังไม่เลิกงาน"}`,
                        }}
                        maxLocal={nowLocal}
                        canUpdate={canUpdate}
                        canDelete={canDelete}
                      />
                    ) : null
                  }
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: string; tone?: "warn" | "bad" }) {
  const color =
    tone === "bad" ? "text-red-600 dark:text-red-400" : tone === "warn" ? "text-amber-600 dark:text-amber-400" : "";
  return (
    <div className="admin-panel flex flex-col gap-1 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

function TimeCell({
  at,
  lat,
  lng,
  withinRadius,
  photoUrl,
  photoTitle,
}: {
  at: string;
  lat: number;
  lng: number;
  withinRadius: boolean;
  photoUrl: string | null;
  photoTitle: string;
}) {
  const time = timeFormat.format(new Date(at));
  return (
    <div className="flex items-center gap-3">
      {photoUrl ? (
        <AttendancePhoto url={photoUrl} title={photoTitle} subtitle={`เวลา ${time} น. · ${lat.toFixed(5)}, ${lng.toFixed(5)}`} mapUrl={mapUrl(lat, lng)} />
      ) : (
        <span className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
          ไม่มีรูป
        </span>
      )}
      <div className="flex flex-col gap-1">
        <span className="font-medium tabular-nums">{time}</span>
        <div className="flex flex-wrap items-center gap-2">
          {!withinRadius && <Badge variant="destructive">นอกรัศมี</Badge>}
          <a href={mapUrl(lat, lng)} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground underline">
            ตำแหน่ง
          </a>
        </div>
      </div>
    </div>
  );
}

function AttendanceTableRow({
  row: r,
  filter,
  actions,
}: {
  row: AdminAttendanceRow;
  filter: AttendanceFilter;
  actions: React.ReactNode;
}) {
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatDate(r.workDate)}</TableCell>
      <TableCell className="whitespace-nowrap">
        <Link href={filterHref(filter, { personId: r.personId })} className="font-medium hover:underline">
          {r.personName || "—"}
        </Link>
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">{r.worksiteName || "—"}</TableCell>
      <TableCell>
        <TimeCell at={r.clockInAt} lat={r.clockInLatitude} lng={r.clockInLongitude} withinRadius={r.clockInWithinRadius} photoUrl={r.clockInPhotoUrl} photoTitle={`เข้างาน · ${r.personName} · ${formatDate(r.workDate)}`} />
      </TableCell>
      <TableCell>
        {r.clockOutAt && r.clockOutLatitude !== null && r.clockOutLongitude !== null ? (
          <div className="flex flex-col gap-1">
            <TimeCell at={r.clockOutAt} lat={r.clockOutLatitude} lng={r.clockOutLongitude} withinRadius={r.clockOutWithinRadius ?? true} photoUrl={r.clockOutPhotoUrl} photoTitle={`เลิกงาน · ${r.personName} · ${formatDate(r.workDate)}`} />
            {r.clockOutWorksiteName && r.clockOutWorksiteName !== r.worksiteName && (
              <span className="text-xs text-amber-700 dark:text-amber-400">เลิกงานที่ {r.clockOutWorksiteName}</span>
            )}
          </div>
        ) : (
          <Badge variant="outline">ยังไม่เลิกงาน</Badge>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {r.workedMinutes === null ? "—" : formatHoursMinutes(r.workedMinutes)}
      </TableCell>
      {actions !== null && <TableCell className="whitespace-nowrap">{actions}</TableCell>}
    </TableRow>
  );
}
