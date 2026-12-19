import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Resource } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

type Relation<T> = T | T[] | null;

function one<T>(value: Relation<T>): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function personName(value: Relation<{ first_name: string; last_name: string }>) {
  const person = one(value);
  return person ? `${person.first_name} ${person.last_name}`.trim() : "พนักงาน";
}

export interface DashboardAttendanceRow {
  id: string;
  personId: string;
  personName: string;
  workDate: string;
  clockInAt: string;
  clockOutAt: string | null;
  isOutOfRadius: boolean;
  worksiteName: string;
}

/** Lightweight attendance feed for the dashboard; deliberately omits photo signing. */
export async function listDashboardAttendance(
  supabase: SupabaseClient,
  from: string,
  to: string,
): Promise<DashboardAttendanceRow[]> {
  await requirePermission(supabase, "employees", "read");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from("attendance_records")
    .select(`
      id, person_id, work_date, clock_in_at, clock_out_at,
      clock_in_within_radius, clock_out_within_radius,
      people ( first_name, last_name ),
      worksites!attendance_records_worksite_id_fkey ( name )
    `)
    .gte("work_date", from)
    .lte("work_date", to)
    .order("clock_in_at", { ascending: false })
    .limit(500);

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    id: row.id as string,
    personId: row.person_id as string,
    personName: personName(row.people as Relation<{ first_name: string; last_name: string }>),
    workDate: row.work_date as string,
    clockInAt: row.clock_in_at as string,
    clockOutAt: row.clock_out_at as string | null,
    isOutOfRadius:
      row.clock_in_within_radius === false || row.clock_out_within_radius === false,
    worksiteName:
      one(row.worksites as Relation<{ name: string }>)?.name ?? "ไม่ระบุไซต์",
  }));
}

export interface DashboardRequestRow {
  id: string;
  personName: string;
  title: string;
  detail: string;
  createdAt: string;
}

export interface DashboardRequestQueue {
  pendingCount: number;
  todayCount: number;
  pending: DashboardRequestRow[];
  today: DashboardRequestRow[];
}

interface QueueConfig {
  resource: Extract<Resource, "leave" | "repairs" | "expenses">;
  table: "leave_requests" | "repair_requests" | "expense_claims";
  columns: string;
  map: (row: Record<string, unknown>) => DashboardRequestRow;
}

async function loadQueue(
  supabase: SupabaseClient,
  todayStart: string,
  config: QueueConfig,
): Promise<DashboardRequestQueue> {
  await requirePermission(supabase, config.resource, "read");

  const pendingQuery = supabase
    .from(config.table)
    .select(config.columns, { count: "exact" })
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(4);
  const todayQuery = supabase
    .from(config.table)
    .select(config.columns, { count: "exact" })
    .gte("created_at", todayStart)
    .order("created_at", { ascending: false })
    .limit(4);

  const [pending, today] = await Promise.all([pendingQuery, todayQuery]);
  if (pending.error) throw new Error(pending.error.message);
  if (today.error) throw new Error(today.error.message);

  return {
    pendingCount: pending.count ?? 0,
    todayCount: today.count ?? 0,
    pending: (pending.data ?? []).map((row) =>
      config.map(row as unknown as Record<string, unknown>)
    ),
    today: (today.data ?? []).map((row) =>
      config.map(row as unknown as Record<string, unknown>)
    ),
  };
}

const PEOPLE_COLUMNS = "people ( first_name, last_name )";

export function loadDashboardLeave(
  supabase: SupabaseClient,
  todayStart: string,
) {
  return loadQueue(supabase, todayStart, {
    resource: "leave",
    table: "leave_requests",
    columns: `id, start_date, end_date, day_part, created_at, leave_types ( name ), ${PEOPLE_COLUMNS}`,
    map: (row) => {
      const leaveType = one(row.leave_types as Relation<{ name: string }>);
      const start = String(row.start_date);
      const end = String(row.end_date);
      return {
        id: String(row.id),
        personName: personName(row.people as Relation<{ first_name: string; last_name: string }>),
        title: leaveType?.name || "คำขอลา",
        detail:
          start !== end ? `${start} ถึง ${end}` : row.day_part === "am" ? `${start} ครึ่งเช้า` : row.day_part === "pm" ? `${start} ครึ่งบ่าย` : start,
        createdAt: String(row.created_at),
      };
    },
  });
}

export function loadDashboardRepairs(
  supabase: SupabaseClient,
  todayStart: string,
) {
  return loadQueue(supabase, todayStart, {
    resource: "repairs",
    table: "repair_requests",
    columns: `id, request_no, item_name, cost, created_at, ${PEOPLE_COLUMNS}`,
    map: (row) => ({
      id: String(row.id),
      personName: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      title: `แจ้งซ่อม #${row.request_no}`,
      detail: `${row.item_name} · ฿${Number(row.cost).toLocaleString("th-TH")}`,
      createdAt: String(row.created_at),
    }),
  });
}

export function loadDashboardExpenses(
  supabase: SupabaseClient,
  todayStart: string,
) {
  return loadQueue(supabase, todayStart, {
    resource: "expenses",
    table: "expense_claims",
    columns: `id, claim_no, amount, created_at, expense_categories ( name ), ${PEOPLE_COLUMNS}`,
    map: (row) => ({
      id: String(row.id),
      personName: personName(row.people as Relation<{ first_name: string; last_name: string }>),
      title: `รายการเบิก #${row.claim_no}`,
      detail: `${one(row.expense_categories as Relation<{ name: string }>)?.name ?? "ไม่ระบุหมวด"} · ฿${Number(row.amount).toLocaleString("th-TH")}`,
      createdAt: String(row.created_at),
    }),
  });
}
