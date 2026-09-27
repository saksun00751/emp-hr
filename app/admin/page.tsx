import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CarFront,
  CheckCircle2,
  Clock3,
  Fuel,
  Gauge,
  MapPinned,
  ReceiptText,
  Users,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import {
  listDashboardAttendance,
  loadDashboardExpenses,
  loadDashboardLeave,
  loadDashboardRepairs,
  type DashboardRequestQueue,
} from "@/lib/admin-dashboard";
import { getCurrentProfile } from "@/lib/auth";
import { bangkokDate } from "@/lib/attendance-geo";
import { listEmployees } from "@/lib/employees";
import { listDepots, listLedger } from "@/lib/fuel/depots";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { isExpiringSoonOrPast } from "@/lib/vehicle-expiry";
import { listVehicles } from "@/lib/vehicles";
import { listWorksites } from "@/lib/worksites";

export const metadata = { title: "แดชบอร์ด" };

const dateFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function bangkokStart(date: string) {
  return new Date(`${date}T00:00:00+07:00`).toISOString();
}

function waitLabel(iso: string | undefined) {
  if (!iso) return "ไม่มีรายการค้าง";
  const hours = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 3_600_000));
  if (hours < 1) return "เข้ามาไม่ถึง 1 ชม.";
  if (hours < 24) return `เก่าสุด ${hours} ชม.`;
  return `เก่าสุด ${Math.floor(hours / 24)} วัน`;
}

function metricValue(value: number) {
  return value.toLocaleString("th-TH");
}

interface DailyActivity {
  id: string;
  href: string;
  title: string;
  detail: string;
  at: string;
  icon: LucideIcon;
  alert?: boolean;
}

interface ModuleRow {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  values: string[][];
}

export default async function AdminPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canRead = (resource: Parameters<typeof canPerform>[1]) =>
    canPerform(profile, resource, "read", grants);
  const access = {
    employees: canRead("employees"),
    leave: canRead("leave"),
    repairs: canRead("repairs"),
    expenses: canRead("expenses"),
    vehicles: canRead("vehicles"),
    worksites: canRead("worksites"),
    fuelStock: canRead("fuel_stock"),
    fuelRecords: canRead("fuel_records"),
  };

  const now = new Date();
  const today = bangkokDate(now);
  const sevenDaysAgo = shiftDate(today, -6);
  const todayStart = bangkokStart(today);
  const tomorrowStart = bangkokStart(shiftDate(today, 1));

  const [employees, attendance, leave, repairs, expenses, vehicles, worksites, depots, fuelToday] =
    await Promise.all([
      access.employees ? listEmployees(supabase) : Promise.resolve(null),
      access.employees
        ? listDashboardAttendance(supabase, sevenDaysAgo, today)
        : Promise.resolve(null),
      access.leave ? loadDashboardLeave(supabase, todayStart) : Promise.resolve(null),
      access.repairs ? loadDashboardRepairs(supabase, todayStart) : Promise.resolve(null),
      access.expenses ? loadDashboardExpenses(supabase, todayStart) : Promise.resolve(null),
      access.vehicles ? listVehicles(supabase) : Promise.resolve(null),
      access.worksites ? listWorksites(supabase) : Promise.resolve(null),
      access.fuelStock || access.fuelRecords ? listDepots(supabase) : Promise.resolve(null),
      access.fuelStock
        ? listLedger(supabase, { fromIso: todayStart, toIso: tomorrowStart, limit: 20 })
        : Promise.resolve(null),
    ]);

  const todayAttendance = attendance?.filter((row) => row.workDate === today) ?? [];
  const presentToday = new Set(todayAttendance.map((row) => row.personId)).size;
  const stillWorking = todayAttendance.filter((row) => !row.clockOutAt).length;
  const outsideRadius = todayAttendance.filter((row) => row.isOutOfRadius).length;
  const workingEmployees =
    employees?.filter((employee) => employee.status === "active" || employee.status === "probation") ?? [];
  const probation = employees?.filter((employee) => employee.status === "probation") ?? [];
  const probationDue = probation.filter(
    (employee) =>
      employee.probationEndDate &&
      employee.probationEndDate >= today &&
      employee.probationEndDate <= shiftDate(today, 30),
  ).length;
  const pendingTotal =
    (leave?.pendingCount ?? 0) + (repairs?.pendingCount ?? 0) + (expenses?.pendingCount ?? 0);
  const lowStock = depots?.filter((depot) => depot.isLow).length ?? 0;
  const expiringVehicles =
    vehicles?.filter(
      (vehicle) =>
        isExpiringSoonOrPast(vehicle.taxExpiryDate, now) ||
        isExpiringSoonOrPast(vehicle.insuranceExpiryDate, now),
    ).length ?? 0;
  const alertsTotal = outsideRadius + lowStock + expiringVehicles + probationDue;

  const headlineStats = [
    access.employees && {
      label: "ลงเวลาแล้ววันนี้",
      value: metricValue(presentToday),
      context: `จากพนักงานปฏิบัติงาน ${metricValue(workingEmployees.length)} คน`,
      href: `/admin/attendance?from=${today}&to=${today}`,
      icon: Users,
      progress: workingEmployees.length ? (presentToday / workingEmployees.length) * 100 : 0,
    },
    access.employees && {
      label: "กำลังปฏิบัติงาน",
      value: metricValue(stillWorking),
      context: outsideRadius ? `${outsideRadius} รายการอยู่นอกรัศมี` : "ไม่มีรายการนอกรัศมี",
      href: `/admin/attendance?from=${today}&to=${today}&status=open`,
      icon: Clock3,
    },
    (access.leave || access.repairs || access.expenses) && {
      label: "รอการอนุมัติ",
      value: metricValue(pendingTotal),
      context: "รวมการลา แจ้งซ่อม และค่าใช้จ่าย",
      href: access.leave ? "/admin/leave" : access.repairs ? "/admin/repairs" : "/admin/expenses",
      icon: CheckCircle2,
    },
    (access.employees || access.vehicles || access.fuelStock || access.fuelRecords) && {
      label: "รายการที่ควรตรวจสอบ",
      value: metricValue(alertsTotal),
      context: alertsTotal ? "จากกำลังคน ทรัพย์สิน และคลัง" : "วันนี้ยังไม่มีความผิดปกติ",
      href: outsideRadius ? `/admin/attendance?from=${today}&to=${today}&status=out_of_radius` : lowStock ? "/admin/fuel" : expiringVehicles ? "/admin/vehicles" : "/admin/employees",
      icon: AlertTriangle,
    },
  ].filter(Boolean) as Array<{
    label: string;
    value: string;
    context: string;
    href: string;
    icon: LucideIcon;
    progress?: number;
  }>;

  const queues = [
    leave && { label: "คำขอลา", href: "/admin/leave", icon: CalendarDays, data: leave },
    repairs && { label: "แจ้งซ่อม", href: "/admin/repairs", icon: Wrench, data: repairs },
    expenses && { label: "เบิกค่าใช้จ่าย", href: "/admin/expenses", icon: ReceiptText, data: expenses },
  ].filter(Boolean) as Array<{
    label: string;
    href: string;
    icon: LucideIcon;
    data: DashboardRequestQueue;
  }>;

  const activities: DailyActivity[] = [
    ...todayAttendance.slice(0, 5).map((row) => ({
      id: `attendance-${row.id}`,
      href: `/admin/attendance?from=${today}&to=${today}`,
      title: `${row.personName} ลงเวลาเข้างาน`,
      detail: `${row.worksiteName}${row.isOutOfRadius ? " · นอกรัศมี" : ""}`,
      at: row.clockInAt,
      icon: Clock3,
      alert: row.isOutOfRadius,
    })),
    ...requestActivities(leave, "/admin/leave", "ส่งคำขอลา", CalendarDays),
    ...requestActivities(repairs, "/admin/repairs", "ส่งรายการแจ้งซ่อม", Wrench),
    ...requestActivities(expenses, "/admin/expenses", "ส่งรายการเบิก", ReceiptText),
    ...(fuelToday ?? []).slice(0, 4).map((row) => ({
      id: `fuel-${row.kind}-${row.id}`,
      href: "/admin/fuel",
      title: row.deltaLitres >= 0 ? "รับน้ำมันเข้าคลัง" : "จ่ายน้ำมันออกจากคลัง",
      detail: `${row.depotName} · ${Math.abs(row.deltaLitres).toLocaleString("th-TH")} ลิตร`,
      at: row.occurredAt,
      icon: Fuel,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 8);

  const modules = [
    employees && {
      label: "พนักงาน",
      description: "กำลังคนและสถานะการจ้าง",
      href: "/admin/employees",
      icon: Users,
      values: [
        [metricValue(workingEmployees.length), "ปฏิบัติงาน"],
        [metricValue(probation.length), "ทดลองงาน"],
        [metricValue(probationDue), "ครบกำหนดใน 30 วัน"],
      ],
    },
    attendance && {
      label: "เวลาเข้า-ออกงาน",
      description: "ข้อมูลลงเวลาของวันนี้",
      href: `/admin/attendance?from=${today}&to=${today}`,
      icon: Clock3,
      values: [
        [metricValue(presentToday), "ลงเวลาแล้ว"],
        [metricValue(stillWorking), "ยังไม่เลิกงาน"],
        [metricValue(outsideRadius), "นอกรัศมี"],
      ],
    },
    leave && requestModule("การลางาน", "/admin/leave", CalendarDays, leave),
    repairs && requestModule("แจ้งซ่อม", "/admin/repairs", Wrench, repairs),
    expenses && requestModule("เบิกค่าใช้จ่าย", "/admin/expenses", ReceiptText, expenses),
    vehicles && {
      label: "รถบริษัท",
      description: "รถที่ใช้งานและเอกสารสำคัญ",
      href: "/admin/vehicles",
      icon: CarFront,
      values: [
        [metricValue(vehicles.length), "ใช้งานอยู่"],
        [metricValue(vehicles.filter((vehicle) => !vehicle.assignedEmployeeId).length), "ยังไม่ผูกพนักงาน"],
        [metricValue(expiringVehicles), "เอกสารใกล้หมดอายุ"],
      ],
    },
    worksites && {
      label: "ไซต์งาน",
      description: "พื้นที่ที่เปิดให้ลงเวลา",
      href: "/admin/worksites",
      icon: MapPinned,
      values: [
        [metricValue(worksites.length), "ไซต์ที่ใช้งาน"],
        [metricValue(worksites.filter((site) => site.enforceRadius).length), "บังคับรัศมี"],
        [metricValue(worksites.filter((site) => !site.enforceRadius).length), "ไม่บังคับรัศมี"],
      ],
    },
    depots && {
      label: "คลังน้ำมัน",
      description: "ระดับคงเหลือและรายการวันนี้",
      href: "/admin/fuel",
      icon: Fuel,
      values: [
        [metricValue(depots.length), "คลังที่ใช้งาน"],
        [metricValue(lowStock), "ใกล้หมด"],
        [metricValue(fuelToday?.length ?? 0), "รายการวันนี้"],
      ],
    },
  ].filter(Boolean) as ModuleRow[];

  const roleLabel = profile.role === "owner" ? "เจ้าของระบบ" : "ผู้ดูแลระบบ";

  return (
    <div className="admin-page">
      <header className="admin-page-header">
        <div>
          <p className="admin-eyebrow">ภาพรวมการทำงาน</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">
            สวัสดี, {profile.display_name}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {dateFormat.format(now)} · ข้อมูลล่าสุดเมื่อ {timeFormat.format(now)} น.
          </p>
        </div>
        <Badge variant="secondary" className="self-start gap-1.5">
          <Gauge className="size-3.5" /> {roleLabel}
        </Badge>
      </header>

      {headlineStats.length > 0 ? (
        <section className="admin-panel grid divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
          {headlineStats.map((stat) => (
            <HeadlineStat key={stat.label} {...stat} />
          ))}
        </section>
      ) : (
        <div className="rounded-2xl border border-dashed border-primary/25 px-6 py-10 text-center text-sm text-muted-foreground">
          ยังไม่มีข้อมูลภาพรวมที่บัญชีนี้มีสิทธิ์เข้าถึง
        </div>
      )}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section>
          <SectionHeading title="คิวงานที่ต้องจัดการ" description="รวมรายการรออนุมัติจากทุกเมนูในจุดเดียว" />
          {queues.length ? (
            <div className="admin-panel divide-y divide-border">
              {queues.map((queue) => <QueueRow key={queue.label} {...queue} />)}
            </div>
          ) : (
            <EmptyLine>บัญชีนี้ไม่มีเมนูอนุมัติที่เข้าถึงได้</EmptyLine>
          )}
        </section>

        <section>
          <SectionHeading title="ความเคลื่อนไหววันนี้" description="รายการล่าสุดจากพนักงานและงานปฏิบัติการ" />
          {activities.length ? (
            <ol className="border-y border-border">
              {activities.map((activity) => <ActivityRow key={activity.id} activity={activity} />)}
            </ol>
          ) : (
            <EmptyLine>วันนี้ยังไม่มีความเคลื่อนไหว</EmptyLine>
          )}
        </section>
      </div>

      <section>
        <SectionHeading title="ภาพรวมแยกตามเมนู" description="สถิติสำคัญและข้อมูลประจำวันที่ใช้ติดตามงานแต่ละส่วน" />
        {modules.length ? (
          <div className="admin-panel divide-y divide-border">
            {modules.map((module) => <ModuleOverviewRow key={module.label} module={module} />)}
          </div>
        ) : (
          <EmptyLine>ยังไม่มีข้อมูลเมนูที่บัญชีนี้เข้าถึงได้</EmptyLine>
        )}
      </section>
    </div>
  );
}

function requestActivities(
  queue: DashboardRequestQueue | null,
  href: string,
  action: string,
  icon: LucideIcon,
): DailyActivity[] {
  return (queue?.today ?? []).map((row) => ({
    id: `${href}-${row.id}`,
    href,
    title: `${row.personName} ${action}`,
    detail: `${row.title} · ${row.detail}`,
    at: row.createdAt,
    icon,
  }));
}

function HeadlineStat({ label, value, context, href, icon: Icon, progress }: {
  label: string;
  value: string;
  context: string;
  href: string;
  icon: LucideIcon;
  progress?: number;
}) {
  return (
    <Link href={href} className="group flex min-h-40 flex-col justify-between p-5 transition hover:bg-secondary/45 sm:p-6">
      <div className="flex items-center justify-between">
        <span className="flex size-9 items-center justify-center rounded-xl bg-secondary text-primary"><Icon className="size-4.5" /></span>
        <ArrowUpRight className="size-4 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
      </div>
      <div className="mt-7">
        <div className="flex items-end justify-between gap-4">
          <div><p className="text-3xl font-semibold tracking-[-0.045em] tabular-nums">{value}</p><p className="mt-1 text-sm font-medium">{label}</p></div>
          {progress !== undefined && <span className="text-xs font-medium tabular-nums text-primary">{Math.round(progress)}%</span>}
        </div>
        {progress !== undefined && <div className="mt-3 h-1 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, progress)}%` }} /></div>}
        <p className="mt-2 text-xs text-muted-foreground">{context}</p>
      </div>
    </Link>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return <div className="mb-3"><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{description}</p></div>;
}

function QueueRow({ label, href, icon: Icon, data }: { label: string; href: string; icon: LucideIcon; data: DashboardRequestQueue }) {
  return (
    <Link href={href} className="group grid gap-4 p-5 transition hover:bg-secondary/40 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="flex min-w-0 items-center gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-secondary/60 text-primary"><Icon className="size-4.5" /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-2"><p className="font-medium">{label}</p>{data.pendingCount > 0 && <span className="size-1.5 rounded-full bg-amber-500" />}</div>
          <p className="mt-1 truncate text-xs text-muted-foreground">{data.pending[0] ? `${data.pending[0].personName} · ${data.pending[0].title}` : "ไม่มีรายการรออนุมัติ"}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-5 pl-14 sm:justify-end sm:pl-0">
        <div className="text-right"><p className="text-2xl font-semibold tabular-nums">{metricValue(data.pendingCount)}</p><p className="text-[11px] text-muted-foreground">{waitLabel(data.pending[0]?.createdAt)}</p></div>
        <ArrowUpRight className="size-4 text-muted-foreground transition group-hover:text-primary" />
      </div>
    </Link>
  );
}

function ActivityRow({ activity }: { activity: DailyActivity }) {
  const Icon = activity.icon;
  return (
    <li>
      <Link href={activity.href} className="group flex gap-3 border-b border-border py-3.5 last:border-b-0">
        <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ${activity.alert ? "bg-amber-500/12 text-amber-600 dark:text-amber-400" : "bg-secondary text-primary"}`}><Icon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3"><p className="truncate text-sm font-medium group-hover:text-primary">{activity.title}</p><time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{timeFormat.format(new Date(activity.at))}</time></div>
          <p className="mt-1 truncate text-xs text-muted-foreground">{activity.detail}</p>
        </div>
      </Link>
    </li>
  );
}

function requestModule(label: string, href: string, icon: LucideIcon, queue: DashboardRequestQueue): ModuleRow {
  return {
    label,
    description: "รายการคำขอและสถานะอนุมัติ",
    href,
    icon,
    values: [
      [metricValue(queue.pendingCount), "รออนุมัติ"],
      [metricValue(queue.todayCount), "ส่งเข้าวันนี้"],
      [waitLabel(queue.pending[0]?.createdAt).replace("เก่าสุด ", ""), "อายุรายการเก่าสุด"],
    ],
  };
}

function ModuleOverviewRow({ module }: { module: ModuleRow }) {
  const Icon = module.icon;
  return (
    <Link href={module.href} className="group grid gap-5 p-5 transition hover:bg-secondary/35 lg:grid-cols-[minmax(190px,1fr)_minmax(0,1.5fr)_auto] lg:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary"><Icon className="size-4" /></span>
        <div className="min-w-0"><p className="text-sm font-semibold">{module.label}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{module.description}</p></div>
      </div>
      <dl className="grid grid-cols-3 gap-3 border-l-0 lg:border-l lg:border-border lg:pl-6">
        {module.values.map(([value, label]) => <div key={label} className="min-w-0"><dd className="text-lg font-semibold tabular-nums sm:text-xl">{value}</dd><dt className="mt-0.5 truncate text-[11px] text-muted-foreground">{label}</dt></div>)}
      </dl>
      <ArrowUpRight className="hidden size-4 text-muted-foreground transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary lg:block" />
    </Link>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-28 items-center justify-center border-y border-dashed border-border px-5 text-center text-sm text-muted-foreground">{children}</div>;
}
