/** The kinds of employee request that wait for an Admin's decision. Safe to import from Client Components. */
export const REQUEST_TYPES = [
  { type: "leave", table: "leave_requests", href: "/admin/leave", label: "คำขอลา" },
  { type: "repair", table: "repair_requests", href: "/admin/repairs", label: "แจ้งซ่อม" },
  { type: "expense", table: "expense_claims", href: "/admin/expenses", label: "เบิกค่าใช้จ่าย" },
  { type: "supply", table: "supply_requests", href: "/admin/supplies", label: "เบิกของ" },
  { type: "correction", table: "attendance_correction_requests", href: "/admin/attendance-corrections", label: "ขอลงเวลาย้อนหลัง" },
  { type: "password_reset", table: "password_reset_requests", href: "/admin/password-resets", label: "ขอรีเซ็ตรหัสผ่าน" },
] as const;

export type RequestType = (typeof REQUEST_TYPES)[number]["type"];

export interface PendingRequestItem {
  id: string;
  personName: string;
  createdAt: string;
}

export interface PendingRequestGroup {
  type: RequestType;
  /** `null` when this type could not be read just now; the caller keeps what it had. */
  count: number | null;
  /** The newest pending requests, newest first. */
  latest: PendingRequestItem[];
}

/**
 * Remembers what is pending and tells whether a newer reading differs, so the page knows its lists are stale.
 * A type that could not be read (`count: null`) keeps its last known value.
 */
export function trackPendingChanges(initial: PendingRequestGroup[]) {
  const seen = new Map<RequestType, string>();
  const changed = (groups: PendingRequestGroup[]) => {
    let differs = false;
    for (const group of groups) {
      if (group.count === null) continue;
      const signature = `${group.count}:${group.latest.map((item) => item.id).join(",")}`;
      if (seen.has(group.type) && seen.get(group.type) !== signature) differs = true;
      seen.set(group.type, signature);
    }
    return differs;
  };
  changed(initial);
  return changed;
}

const OUTCOMES: Record<string, { tone: "success" | "error" | "info"; label: string }> = {
  approved: { tone: "success", label: "อนุมัติแล้ว" },
  completed: { tone: "success", label: "ดำเนินการแล้ว" },
  rejected: { tone: "error", label: "ไม่อนุมัติ" },
  cancelled: { tone: "info", label: "พนักงานยกเลิก" },
};

const RECENT_MS = 5 * 60_000;

/**
 * What to announce for an updated request row, if anything. Only rows this page saw pending, or decided just now,
 * count: a later edit to an old decision is not news.
 */
export function decisionNotice(
  type: RequestType,
  row: { status?: unknown; decided_at?: unknown },
  wasPending: boolean,
  now: number,
) {
  const outcome = OUTCOMES[String(row.status)];
  if (!outcome) return null;
  const decidedAt = typeof row.decided_at === "string" ? Date.parse(row.decided_at) : NaN;
  if (!wasPending && !(now - decidedAt < RECENT_MS)) return null;
  const { label } = REQUEST_TYPES.find((entry) => entry.type === type)!;
  return { tone: outcome.tone, title: `${label}: ${outcome.label}` };
}
