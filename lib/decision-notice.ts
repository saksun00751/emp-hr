import {
  attendanceDetails, expenseDetails, formatDecisionNotice, leaveDetails, repairDetails, supplyDetails, type DecisionKind,
} from "./decision-notice-format";
import { notifyPerson } from "./line";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { loadLines, type LegacySupplyItem } from "./supply-lines";

type Admin = ReturnType<typeof createServiceRoleSupabaseClient>;

export interface DecisionNotice {
  kind: DecisionKind;
  requestId: string;
  approved: boolean;
  approverId: string;
  note: string | null;
  title?: string;
  /** Attendance corrections only: the times the Admin chose, passed in by the decision that just set them. */
  clockInAt?: string | null;
  clockOutAt?: string | null;
}

const one = <T>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

async function readRow(admin: Admin, table: string, columns: string, id: string) {
  const { data, error } = await admin.from(table).select(columns).eq("id", id).single();
  if (error) throw new Error(error.message);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return data as any;
}

async function loadDetails(admin: Admin, notice: DecisionNotice): Promise<string[]> {
  const id = notice.requestId;
  switch (notice.kind) {
    case "leave": {
      const r = await readRow(admin, "leave_requests", "start_date, end_date, day_part, days, reason, leave_types ( name )", id);
      return leaveDetails({ typeName: one<{ name: string }>(r.leave_types)?.name ?? null, startDate: r.start_date, endDate: r.end_date, dayPart: r.day_part, days: r.days, reason: r.reason });
    }
    case "expense": {
      const r = await readRow(admin, "expense_claims", "claim_no, expense_date, amount, description, expense_categories ( name )", id);
      return expenseDetails({ claimNo: r.claim_no, categoryName: one<{ name: string }>(r.expense_categories)?.name ?? null, expenseDate: r.expense_date, amount: r.amount, description: r.description });
    }
    case "repair": {
      const r = await readRow(admin, "repair_requests", "request_no, item_name, repair_date, description, repair_types ( name )", id);
      return repairDetails({ requestNo: r.request_no, typeName: one<{ name: string }>(r.repair_types)?.name ?? null, itemName: r.item_name, repairDate: r.repair_date, description: r.description });
    }
    case "supply": {
      const r = await readRow(admin, "supply_requests", "request_no, reason, items", id);
      const lines = (await loadLines(admin, [id])).get(id) ?? [];
      const items = lines.length
        ? lines.map((l) => ({ name: l.itemName, unit: l.unit, qty: notice.approved ? (l.qtyApproved ?? l.qtyRequested) : l.qtyRequested })).filter((l) => l.qty > 0)
        : ((r.items ?? []) as LegacySupplyItem[]).map((i) => ({ name: i.name, unit: i.unit, qty: i.quantity }));
      return supplyDetails({ requestNo: r.request_no, items, reason: r.reason });
    }
    case "attendance": {
      const r = await readRow(admin, "attendance_correction_requests", "work_date, reason", id);
      return attendanceDetails({ workDate: r.work_date, reason: r.reason, clockInAt: notice.clockInAt ?? null, clockOutAt: notice.clockOutAt ?? null });
    }
  }
}

/**
 * Tells the employee how their request was decided. The decision is already committed when this runs, so it
 * never throws; a failed lookup only shortens the message.
 */
export async function sendDecisionNotice(personId: string, notice: DecisionNotice): Promise<void> {
  try {
    const admin = createServiceRoleSupabaseClient();
    const [details, approver] = await Promise.all([
      loadDetails(admin, notice).catch((error) => {
        console.error("decision notice details unavailable", error);
        return [];
      }),
      admin.from("profiles").select("username").eq("id", notice.approverId).maybeSingle(),
    ]);
    await notifyPerson(personId, formatDecisionNotice({
      kind: notice.kind, approved: notice.approved, title: notice.title, details, note: notice.note,
      approver: (approver.data?.username as string | undefined) ?? null, decidedAt: new Date().toISOString(),
    }));
  } catch (error) {
    console.error("decision notification skipped", error);
  }
}
