import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { assertOwnExpensePhotos, MAX_EXPENSE_PHOTOS, signedExpensePhotoUrls } from "./expense-photos";
import { notifyPerson } from "./line";

export { PermissionDeniedError } from "./permissions";

/**
 * Expenses (เบิกค่าใช้จ่าย): an Employee who has already paid for something on
 * the company's behalf asks, through the Employee App, to be reimbursed, and
 * back office approves or rejects the claim (like leave and repairs). There
 * are no advances — every claim is for money already spent, and needs at
 * least one receipt photo. Employee-side functions use the service-role client
 * keyed by the `person_id` of a verified Employee App Access Token (same
 * posture as lib/repairs.ts); admin-side functions use `requireCan` on the
 * `expenses` permission-matrix resource. Expense Categories live in
 * lib/expense-categories.ts.
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "expenses", action);
}

export const EXPENSE_STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export type ExpenseDecision = "approved" | "rejected";

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  pending: "รออนุมัติ",
  approved: "อนุมัติ",
  rejected: "ไม่อนุมัติ",
  cancelled: "ยกเลิก",
};

export class ExpenseError extends Error {
  constructor(
    public readonly code: "invalid_request" | "category_not_found" | "not_pending" | "not_found",
    message: string
  ) {
    super(message);
    this.name = "ExpenseError";
  }
}

const MAX_DESCRIPTION = 2000;
const MAX_NOTE = 2000;
export const MIN_EXPENSE_PHOTOS = 1;

// ---- Shapes ----

export interface AppExpenseCategory {
  id: string;
  name: string;
}

export interface ExpenseClaim {
  id: string;
  claimNo: number;
  categoryId: string;
  categoryName: string;
  /** Date the money was spent, `YYYY-MM-DD` (Bangkok). */
  expenseDate: string;
  /** The amount being claimed, in baht. */
  amount: number;
  description: string;
  /** Signed, time-limited URLs (private bucket), regenerated on every read. */
  photoUrls: string[];
  status: ExpenseStatus;
  /** Back office's note on the decision (the reason when rejected). */
  decisionNote: string | null;
  decidedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface AdminExpenseClaim extends ExpenseClaim {
  personId: string;
  personName: string;
  photoPaths: string[];
}

interface ExpenseRow {
  id: string;
  claim_no: number;
  person_id: string;
  category_id: string;
  expense_date: string;
  amount: number | string;
  description: string;
  photo_paths: string[];
  status: ExpenseStatus;
  decision_note: string | null;
  decided_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  expense_categories: { name: string } | { name: string }[] | null;
  people?: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
}

const EXPENSE_COLUMNS = `
  id, claim_no, person_id, category_id, expense_date, amount, description,
  photo_paths, status, decision_note, decided_at, cancelled_at, created_at,
  expense_categories ( name )
`;
const ADMIN_EXPENSE_COLUMNS = `${EXPENSE_COLUMNS}, people ( first_name, last_name )`;

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function toExpenseClaim(row: ExpenseRow, urls: Map<string, string>): ExpenseClaim {
  return {
    id: row.id,
    claimNo: Number(row.claim_no),
    categoryId: row.category_id,
    categoryName: one(row.expense_categories)?.name ?? "",
    expenseDate: row.expense_date,
    amount: Number(row.amount),
    description: row.description,
    photoUrls: row.photo_paths.map((p) => urls.get(p)).filter((u): u is string => !!u),
    status: row.status,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
  };
}

async function toExpenseClaims(rows: ExpenseRow[]): Promise<ExpenseClaim[]> {
  const urls = await signedExpensePhotoUrls(rows.flatMap((r) => r.photo_paths));
  return rows.map((row) => toExpenseClaim(row, urls));
}

function toAdminClaim(row: ExpenseRow, urls: Map<string, string>): AdminExpenseClaim {
  const person = one(row.people);
  return {
    ...toExpenseClaim(row, urls),
    personId: row.person_id,
    personName: person ? `${person.first_name} ${person.last_name}`.trim() : "",
    photoPaths: row.photo_paths,
  };
}

// ---- Employee side ----

/** Active Expense Categories for the app's picker, in the admin's order. */
export async function listAppExpenseCategories(): Promise<AppExpenseCategory[]> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_categories")
    .select("id, name")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((c) => ({ id: c.id, name: c.name }));
}

export interface SubmitExpenseInput {
  categoryId: string;
  /** Date the money was spent `YYYY-MM-DD` (Bangkok); blank = today. Never in the future. */
  expenseDate?: string | null;
  /** The amount being claimed, in baht; required and above zero. */
  amount: string | number | null;
  description: string;
  /** Paths returned by POST /expense/photos; at least one is required. */
  photoPaths?: string[];
  /** Idempotency key: resubmitting the same id returns the original claim. */
  clientRequestId?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Today's date in Bangkok as `YYYY-MM-DD`. */
export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

/** A real calendar date, not after `today`; blank = `today`. Pure — unit-tested. */
export function parseExpenseDate(raw: string | null | undefined, today: string): string {
  const value = (raw ?? "").trim();
  if (!value) return today;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  if (!valid) throw new ExpenseError("invalid_request", "วันที่ค่าใช้จ่ายไม่ถูกต้อง");
  if (value > today) throw new ExpenseError("invalid_request", "วันที่ค่าใช้จ่ายต้องไม่เกินวันนี้");
  return value;
}

/** A baht amount (commas allowed): required, above zero, at most 99,999,999.99. Pure — unit-tested. */
export function parseExpenseAmount(raw: string | number | null | undefined): number {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) {
    throw new ExpenseError("invalid_request", "กรุณาระบุจำนวนเงิน");
  }
  const value = typeof raw === "number" ? raw : Number(raw.trim().replace(/,/g, ""));
  if (!Number.isFinite(value)) throw new ExpenseError("invalid_request", "จำนวนเงินต้องเป็นตัวเลข");
  if (value <= 0) throw new ExpenseError("invalid_request", "จำนวนเงินต้องมากกว่า 0");
  if (value > 99_999_999.99) throw new ExpenseError("invalid_request", "จำนวนเงินไม่ถูกต้อง");
  return Math.round(value * 100) / 100;
}

/** Validates and normalises a submission. Pure — unit-tested. */
export function parseSubmitInput(input: SubmitExpenseInput, today: string = bangkokToday()) {
  if (!UUID_RE.test(input.categoryId ?? "")) throw new ExpenseError("invalid_request", "กรุณาเลือกหมวดค่าใช้จ่าย");
  const description = (input.description ?? "").trim();
  if (!description) throw new ExpenseError("invalid_request", "กรุณากรอกรายละเอียดค่าใช้จ่าย");
  if (description.length > MAX_DESCRIPTION) {
    throw new ExpenseError("invalid_request", `รายละเอียดยาวเกินไป (ไม่เกิน ${MAX_DESCRIPTION} ตัวอักษร)`);
  }
  const photoPaths = [...new Set(input.photoPaths ?? [])];
  if (photoPaths.length < MIN_EXPENSE_PHOTOS) {
    throw new ExpenseError("invalid_request", `กรุณาแนบรูปหลักฐานอย่างน้อย ${MIN_EXPENSE_PHOTOS} รูป`);
  }
  if (photoPaths.length > MAX_EXPENSE_PHOTOS) {
    throw new ExpenseError("invalid_request", `แนบรูปได้สูงสุด ${MAX_EXPENSE_PHOTOS} รูป`);
  }
  if (input.clientRequestId && !UUID_RE.test(input.clientRequestId)) {
    throw new ExpenseError("invalid_request", "client_request_id ไม่ถูกต้อง");
  }
  return {
    description,
    photoPaths,
    expenseDate: parseExpenseDate(input.expenseDate, today),
    amount: parseExpenseAmount(input.amount),
  };
}

/** Submits an Expense Claim. The Employee App sends photos first (POST /expense/photos) and passes their paths. */
export async function submitExpense(personId: string, input: SubmitExpenseInput): Promise<ExpenseClaim> {
  const { description, photoPaths, expenseDate, amount } = parseSubmitInput(input);
  const admin = createServiceRoleSupabaseClient();

  if (input.clientRequestId) {
    const { data: existing, error } = await admin
      .from("expense_claims")
      .select(EXPENSE_COLUMNS)
      .eq("person_id", personId)
      .eq("client_request_id", input.clientRequestId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (existing) return (await toExpenseClaims([existing as unknown as ExpenseRow]))[0];
  }

  const { data: category, error: categoryError } = await admin
    .from("expense_categories")
    .select("id")
    .eq("id", input.categoryId)
    .eq("is_active", true)
    .maybeSingle();
  if (categoryError) throw new Error(categoryError.message);
  if (!category) throw new ExpenseError("category_not_found", "ไม่พบหมวดค่าใช้จ่ายนี้ หรือปิดใช้งานแล้ว");

  await assertOwnExpensePhotos(personId, photoPaths);

  const { data, error } = await admin
    .from("expense_claims")
    .insert({
      person_id: personId,
      category_id: input.categoryId,
      expense_date: expenseDate,
      amount,
      description,
      photo_paths: photoPaths,
      client_request_id: input.clientRequestId ?? null,
    })
    .select(EXPENSE_COLUMNS)
    .single();

  if (error?.code === "23505" && input.clientRequestId) {
    // Lost a race with a concurrent identical submission — return the winner.
    const { data: winner } = await admin
      .from("expense_claims")
      .select(EXPENSE_COLUMNS)
      .eq("person_id", personId)
      .eq("client_request_id", input.clientRequestId)
      .maybeSingle();
    if (winner) return (await toExpenseClaims([winner as unknown as ExpenseRow]))[0];
  }
  if (error || !data) throw new Error(error?.message ?? "ไม่สามารถส่งรายการเบิกได้");

  return (await toExpenseClaims([data as unknown as ExpenseRow]))[0];
}

/** The Employee's own Expense Claims, most recent first. */
export async function listMyExpenses(personId: string): Promise<ExpenseClaim[]> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_claims")
    .select(EXPENSE_COLUMNS)
    .eq("person_id", personId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return toExpenseClaims((data ?? []) as unknown as ExpenseRow[]);
}

/** Cancels the Employee's own claim, only while it is still `pending`. */
export async function cancelMyExpense(personId: string, claimId: string): Promise<ExpenseClaim> {
  if (!UUID_RE.test(claimId)) throw new ExpenseError("not_found", "ไม่พบรายการเบิกนี้");
  const now = new Date().toISOString();
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("expense_claims")
    .update({ status: "cancelled", cancelled_at: now, updated_at: now })
    .eq("id", claimId)
    .eq("person_id", personId)
    .eq("status", "pending")
    .select(EXPENSE_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    throw new ExpenseError("not_pending", "ยกเลิกได้เฉพาะรายการที่ยังรออนุมัติเท่านั้น");
  }
  return (await toExpenseClaims([data as unknown as ExpenseRow]))[0];
}

// ---- Admin side ----

export interface ExpenseListFilter {
  status?: ExpenseStatus | null;
  categoryId?: string | null;
}

/** Expense Claims across all Employees, newest first. Requires `expenses:read`. */
export async function listAllExpenses(supabase: SupabaseClient, filter: ExpenseListFilter = {}): Promise<AdminExpenseClaim[]> {
  await requireCan(supabase, "read");

  let query = supabase.from("expense_claims").select(ADMIN_EXPENSE_COLUMNS).order("created_at", { ascending: false }).limit(500);
  if (filter.status) query = query.eq("status", filter.status);
  if (filter.categoryId) query = query.eq("category_id", filter.categoryId);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as unknown as ExpenseRow[];
  const urls = await signedExpensePhotoUrls(rows.flatMap((r) => r.photo_paths));
  return rows.map((row) => toAdminClaim(row, urls));
}

/** Counts of claims per status, for the list header. Requires `expenses:read`. */
export async function countExpensesByStatus(supabase: SupabaseClient): Promise<Record<ExpenseStatus, number>> {
  await requireCan(supabase, "read");
  const counts = Object.fromEntries(EXPENSE_STATUSES.map((s) => [s, 0])) as Record<ExpenseStatus, number>;
  const { data, error } = await supabase.from("expense_claims").select("status");
  if (error) throw new Error(error.message);
  for (const row of data ?? []) counts[row.status as ExpenseStatus] += 1;
  return counts;
}

/**
 * Approves or rejects a pending Expense Claim. Requires `expenses:update`.
 * A rejection needs a reason (the Employee sees it); an approval note is
 * optional. The write is conditional on `pending`, so a claim already decided
 * (or cancelled by the Employee meanwhile) throws `not_pending`.
 */
export async function decideExpense(
  supabase: SupabaseClient,
  claimId: string,
  decision: ExpenseDecision,
  note: string | null
): Promise<AdminExpenseClaim> {
  await requireCan(supabase, "update");
  if (decision !== "approved" && decision !== "rejected") throw new ExpenseError("invalid_request", "ผลการพิจารณาไม่ถูกต้อง");
  if (!UUID_RE.test(claimId)) throw new ExpenseError("not_found", "ไม่พบรายการเบิกนี้");
  const decisionNote = cleanText(note, MAX_NOTE, "หมายเหตุ");
  if (decision === "rejected" && !decisionNote) throw new ExpenseError("invalid_request", "กรุณาระบุเหตุผลที่ไม่อนุมัติ");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("ยังไม่ได้เข้าสู่ระบบ");

  const now = new Date().toISOString();
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("expense_claims")
    .update({ status: decision, decision_note: decisionNote, decided_by: user.id, decided_at: now, updated_at: now })
    .eq("id", claimId)
    .eq("status", "pending")
    .select(ADMIN_EXPENSE_COLUMNS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const { data: exists } = await admin.from("expense_claims").select("id").eq("id", claimId).maybeSingle();
    if (!exists) throw new ExpenseError("not_found", "ไม่พบรายการเบิกนี้");
    throw new ExpenseError("not_pending", "รายการนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า");
  }

  const row = data as unknown as ExpenseRow;
  void notifyPerson(
    row.person_id,
    `${decision === "approved" ? "คำขอเบิกค่าใช้จ่ายของท่านได้รับการอนุมัติแล้ว" : "คำขอเบิกค่าใช้จ่ายของท่านไม่ได้รับการอนุมัติ"}\nเลขที่ ${row.claim_no} · จำนวนเงิน ฿${Number(row.amount).toLocaleString("th-TH")}${decisionNote ? `\nหมายเหตุ: ${decisionNote}` : ""}`,
  );
  return toAdminClaim(row, await signedExpensePhotoUrls(row.photo_paths));
}

function cleanText(raw: string | null | undefined, max: number, label: string): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  if (value.length > max) throw new ExpenseError("invalid_request", `${label}ยาวเกินไป (ไม่เกิน ${max} ตัวอักษร)`);
  return value;
}
