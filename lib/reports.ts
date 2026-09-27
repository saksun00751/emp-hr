import type { SupabaseClient } from "@supabase/supabase-js";
import { formatHoursMinutes, workedMinutes } from "./attendance-admin";
import { EMPLOYMENT_STATUS_LABELS, type EmploymentStatus } from "./employees";
import { EXPENSE_STATUS_LABELS, type ExpenseStatus } from "./expenses";
import { requirePermission } from "./permissions";
import { REPAIR_STATUS_LABELS, type RepairStatus } from "./repairs";
import type { ReportSlug } from "./report-catalog";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export const MAX_REPORT_DAYS = 366;
export const MAX_REPORT_ROWS = 500;
const MAX_REPORT_SOURCE_ROWS = 5000;

export interface ReportRange {
  from: string;
  to: string;
}

export interface ReportMetric {
  label: string;
  value: string;
  detail?: string;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: "left" | "right";
}

export interface ReportResult {
  metrics: ReportMetric[];
  columns: ReportColumn[];
  rows: Array<Record<string, string>>;
  truncated: boolean;
  emptyText: string;
}

type SearchParams = Record<string, string | string[] | undefined>;
type Relation<T> = T | T[] | null;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function validDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function normalizeReportRange(raw: SearchParams, today: string): ReportRange {
  let from = validDate(first(raw.from)) ? first(raw.from)! : `${today.slice(0, 8)}01`;
  let to = validDate(first(raw.to)) ? first(raw.to)! : today;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) >= MAX_REPORT_DAYS) from = shiftDate(to, -(MAX_REPORT_DAYS - 1));
  return { from, to };
}

function one<T>(value: Relation<T>): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function personName(value: Relation<{ first_name: string; last_name: string }>) {
  const person = one(value);
  return person ? `${person.first_name} ${person.last_name}`.trim() : "—";
}

function thaiDate(value: string) {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" })
    .format(new Date(`${value}T00:00:00Z`));
}

function countMetric(value: number) {
  return value.toLocaleString("th-TH");
}

function baht(value: number) {
  return `฿${value.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function daysInclusive(from: string, to: string) {
  return Math.max(1, daysBetween(from, to) + 1);
}

function bangkokStart(date: string) {
  return new Date(`${date}T00:00:00+07:00`).toISOString();
}

export async function loadReport(
  supabase: SupabaseClient,
  slug: ReportSlug,
  range: ReportRange,
): Promise<ReportResult> {
  switch (slug) {
    case "employees":
      return employeeReport(supabase, range);
    case "attendance":
      return attendanceReport(supabase, range);
    case "leave":
      return leaveReport(supabase, range);
    case "departments":
      return departmentReport(supabase, range);
    case "vehicles":
      return vehicleReport(supabase, range);
    case "worksites":
      return worksiteReport(supabase, range);
    case "repairs":
      return repairReport(supabase, range);
    case "expenses":
      return expenseReport(supabase, range);
  }
}

async function employeeReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "employees", "read");
  const { data, error } = await supabase
    .from("employments")
    .select("id, employee_code, start_date, status, position, people(first_name,last_name), departments(name)")
    .gte("start_date", range.from)
    .lte("start_date", range.to)
    .order("start_date", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const statusCount = (status: EmploymentStatus) => all.filter((row) => row.status === status).length;
  return {
    metrics: [
      { label: "เริ่มงานในช่วงนี้", value: countMetric(all.length), detail: "รายการจ้างงาน" },
      { label: "ทำงานอยู่", value: countMetric(statusCount("active")) },
      { label: "ทดลองงาน", value: countMetric(statusCount("probation")) },
      { label: "พ้นสภาพ/พักงาน", value: countMetric(statusCount("terminated") + statusCount("suspended")) },
    ],
    columns: [
      { key: "date", label: "วันที่เริ่มงาน" }, { key: "code", label: "รหัส" },
      { key: "name", label: "พนักงาน" }, { key: "department", label: "แผนก" },
      { key: "position", label: "ตำแหน่ง" }, { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.start_date)), code: String(row.employee_code),
      name: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      department: one(row.departments as Relation<{ name: string }>)?.name ?? "—",
      position: String(row.position), status: EMPLOYMENT_STATUS_LABELS[row.status as EmploymentStatus],
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีพนักงานเริ่มงานในช่วงวันที่เลือก",
  };
}

async function attendanceReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "employees", "read");
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("attendance_records")
    .select("id, person_id, work_date, clock_in_at, clock_out_at, clock_in_within_radius, clock_out_within_radius, people(first_name,last_name), worksites!attendance_records_worksite_id_fkey(name)")
    .gte("work_date", range.from)
    .lte("work_date", range.to)
    .order("work_date", { ascending: false })
    .order("clock_in_at", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const minutes = all.reduce((sum, row) => sum + (workedMinutes(String(row.clock_in_at), row.clock_out_at ? String(row.clock_out_at) : null) ?? 0), 0);
  const isOutside = (row: Record<string, unknown>) => row.clock_in_within_radius === false || row.clock_out_within_radius === false;
  return {
    metrics: [
      { label: "รายการลงเวลา", value: countMetric(all.length) },
      { label: "พนักงาน", value: countMetric(new Set(all.map((row) => row.person_id)).size) },
      { label: "ชั่วโมงรวม", value: formatHoursMinutes(minutes), detail: "ชั่วโมง:นาที" },
      { label: "นอกรัศมี", value: countMetric(all.filter(isOutside).length) },
    ],
    columns: [
      { key: "date", label: "วันที่" }, { key: "name", label: "พนักงาน" },
      { key: "worksite", label: "ไซต์งาน" }, { key: "clockIn", label: "เข้างาน" },
      { key: "clockOut", label: "เลิกงาน" }, { key: "hours", label: "ชั่วโมง", align: "right" },
      { key: "radius", label: "รัศมี" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.work_date)),
      name: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      worksite: one(row.worksites as Relation<{ name: string }>)?.name ?? "—",
      clockIn: new Date(String(row.clock_in_at)).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }),
      clockOut: row.clock_out_at ? new Date(String(row.clock_out_at)).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) : "ยังไม่เลิกงาน",
      hours: row.clock_out_at ? formatHoursMinutes(workedMinutes(String(row.clock_in_at), String(row.clock_out_at)) ?? 0) : "—",
      radius: isOutside(row) ? "นอกรัศมี" : "ปกติ",
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีข้อมูลลงเวลาในช่วงวันที่เลือก",
  };
}

async function leaveReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "leave", "read");
  const { data, error } = await supabase
    .from("leave_requests")
    .select("id, start_date, end_date, status, people(first_name,last_name), leave_types(name)")
    .lte("start_date", range.to)
    .gte("end_date", range.from)
    .order("start_date", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const statusLabel: Record<string, string> = { pending: "รออนุมัติ", approved: "อนุมัติ", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิก" };
  return {
    metrics: [
      { label: "คำขอลา", value: countMetric(all.length) },
      { label: "อนุมัติ", value: countMetric(all.filter((row) => row.status === "approved").length) },
      { label: "รออนุมัติ", value: countMetric(all.filter((row) => row.status === "pending").length) },
      { label: "จำนวนวันรวม", value: countMetric(all.reduce((sum, row) => sum + daysInclusive(String(row.start_date), String(row.end_date)), 0)), detail: "วันตามปฏิทิน" },
    ],
    columns: [
      { key: "from", label: "เริ่มลา" }, { key: "to", label: "สิ้นสุด" },
      { key: "name", label: "พนักงาน" }, { key: "type", label: "ประเภท" },
      { key: "days", label: "วัน", align: "right" }, { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      from: thaiDate(String(row.start_date)), to: thaiDate(String(row.end_date)),
      name: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      type: one(row.leave_types as Relation<{ name: string }>)?.name ?? "—",
      days: countMetric(daysInclusive(String(row.start_date), String(row.end_date))),
      status: statusLabel[String(row.status)] ?? String(row.status),
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีคำขอลาที่ทับซ้อนกับช่วงวันที่เลือก",
  };
}

async function departmentReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "departments", "read");
  const { data, error } = await supabase
    .from("departments")
    .select("id, name, is_active, created_at, department_positions(id)")
    .gte("created_at", bangkokStart(range.from))
    .lt("created_at", bangkokStart(shiftDate(range.to, 1)))
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const countRelation = (value: unknown) => Array.isArray(value) ? value.length : 0;
  return {
    metrics: [
      { label: "สร้างในช่วงนี้", value: countMetric(all.length), detail: "แผนก" },
      { label: "เปิดใช้งาน", value: countMetric(all.filter((row) => row.is_active).length) },
      { label: "ตำแหน่งรวม", value: countMetric(all.reduce((sum, row) => sum + countRelation(row.department_positions), 0)) },
      { label: "ปิดใช้งาน", value: countMetric(all.filter((row) => !row.is_active).length) },
    ],
    columns: [
      { key: "date", label: "วันที่สร้าง" }, { key: "name", label: "แผนก" },
      { key: "positions", label: "ตำแหน่ง", align: "right" },
      { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.created_at).slice(0, 10)), name: String(row.name),
      positions: countMetric(countRelation(row.department_positions)),
      status: row.is_active ? "เปิดใช้งาน" : "ปิดใช้งาน",
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีแผนกที่สร้างในช่วงวันที่เลือก",
  };
}

async function vehicleReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "vehicles", "read");
  const { data, error } = await supabase
    .from("vehicles")
    .select("id, license_plate, brand, model, is_active, assigned_employee_id, created_at")
    .gte("created_at", bangkokStart(range.from))
    .lt("created_at", bangkokStart(shiftDate(range.to, 1)))
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  return {
    metrics: [
      { label: "เพิ่มในช่วงนี้", value: countMetric(all.length), detail: "คัน" },
      { label: "เปิดใช้งาน", value: countMetric(all.filter((row) => row.is_active).length) },
      { label: "ผูกพนักงานแล้ว", value: countMetric(all.filter((row) => row.assigned_employee_id).length) },
      { label: "ยังไม่ผูกพนักงาน", value: countMetric(all.filter((row) => !row.assigned_employee_id).length) },
    ],
    columns: [
      { key: "date", label: "วันที่เพิ่ม" }, { key: "plate", label: "ทะเบียน" },
      { key: "vehicle", label: "ยี่ห้อ / รุ่น" }, { key: "assignment", label: "การผูกพนักงาน" },
      { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.created_at).slice(0, 10)), plate: String(row.license_plate),
      vehicle: `${row.brand} ${row.model}`, assignment: row.assigned_employee_id ? "ผูกแล้ว" : "ยังไม่ผูก",
      status: row.is_active ? "เปิดใช้งาน" : "ปลดระวาง",
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีรถที่เพิ่มในช่วงวันที่เลือก",
  };
}

async function worksiteReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "worksites", "read");
  const { data, error } = await supabase
    .from("worksites")
    .select("id, name, radius_meters, enforce_radius, is_active, created_at")
    .gte("created_at", bangkokStart(range.from))
    .lt("created_at", bangkokStart(shiftDate(range.to, 1)))
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  return {
    metrics: [
      { label: "เพิ่มในช่วงนี้", value: countMetric(all.length), detail: "ไซต์" },
      { label: "เปิดใช้งาน", value: countMetric(all.filter((row) => row.is_active).length) },
      { label: "บังคับรัศมี", value: countMetric(all.filter((row) => row.enforce_radius).length) },
      { label: "ไม่บังคับรัศมี", value: countMetric(all.filter((row) => !row.enforce_radius).length) },
    ],
    columns: [
      { key: "date", label: "วันที่เพิ่ม" }, { key: "name", label: "ไซต์งาน" },
      { key: "radius", label: "รัศมี", align: "right" }, { key: "enforce", label: "การตรวจรัศมี" },
      { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.created_at).slice(0, 10)), name: String(row.name),
      radius: `${Number(row.radius_meters).toLocaleString("th-TH")} ม.`, enforce: row.enforce_radius ? "บังคับ" : "ไม่บังคับ",
      status: row.is_active ? "เปิดใช้งาน" : "ปิดใช้งาน",
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีไซต์งานที่เพิ่มในช่วงวันที่เลือก",
  };
}

async function repairReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "repairs", "read");
  const { data, error } = await supabase
    .from("repair_requests")
    .select("id, request_no, repair_date, item_name, cost, status, people(first_name,last_name), repair_types(name)")
    .gte("repair_date", range.from)
    .lte("repair_date", range.to)
    .order("repair_date", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const total = all.reduce((sum, row) => sum + Number(row.cost), 0);
  return {
    metrics: [
      { label: "รายการแจ้งซ่อม", value: countMetric(all.length) },
      { label: "รออนุมัติ", value: countMetric(all.filter((row) => row.status === "pending").length) },
      { label: "อนุมัติ", value: countMetric(all.filter((row) => row.status === "approved").length) },
      { label: "มูลค่ารวม", value: baht(total) },
    ],
    columns: [
      { key: "date", label: "วันที่" }, { key: "no", label: "เลขที่" }, { key: "name", label: "ผู้แจ้ง" },
      { key: "type", label: "ประเภท" }, { key: "item", label: "อุปกรณ์" },
      { key: "cost", label: "ค่าใช้จ่าย", align: "right" }, { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.repair_date)), no: `#${row.request_no}`,
      name: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      type: one(row.repair_types as Relation<{ name: string }>)?.name ?? "—", item: String(row.item_name),
      cost: baht(Number(row.cost)), status: REPAIR_STATUS_LABELS[row.status as RepairStatus],
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีรายการแจ้งซ่อมในช่วงวันที่เลือก",
  };
}

async function expenseReport(supabase: SupabaseClient, range: ReportRange): Promise<ReportResult> {
  await requirePermission(supabase, "expenses", "read");
  const { data, error } = await supabase
    .from("expense_claims")
    .select("id, claim_no, expense_date, amount, status, people(first_name,last_name), expense_categories(name)")
    .gte("expense_date", range.from)
    .lte("expense_date", range.to)
    .order("expense_date", { ascending: false })
    .limit(MAX_REPORT_SOURCE_ROWS + 1);
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const page = all.slice(0, MAX_REPORT_ROWS);
  const total = all.reduce((sum, row) => sum + Number(row.amount), 0);
  return {
    metrics: [
      { label: "รายการเบิก", value: countMetric(all.length) },
      { label: "รออนุมัติ", value: countMetric(all.filter((row) => row.status === "pending").length) },
      { label: "อนุมัติ", value: countMetric(all.filter((row) => row.status === "approved").length) },
      { label: "ยอดเบิกรวม", value: baht(total) },
    ],
    columns: [
      { key: "date", label: "วันที่" }, { key: "no", label: "เลขที่" }, { key: "name", label: "ผู้เบิก" },
      { key: "category", label: "หมวด" }, { key: "amount", label: "จำนวนเงิน", align: "right" },
      { key: "status", label: "สถานะ" },
    ],
    rows: page.map((row) => ({
      date: thaiDate(String(row.expense_date)), no: `#${row.claim_no}`,
      name: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      category: one(row.expense_categories as Relation<{ name: string }>)?.name ?? "—",
      amount: baht(Number(row.amount)), status: EXPENSE_STATUS_LABELS[row.status as ExpenseStatus],
    })),
    truncated: all.length > MAX_REPORT_ROWS,
    emptyText: "ไม่มีรายการเบิกค่าใช้จ่ายในช่วงวันที่เลือก",
  };
}
