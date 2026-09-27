import { describe, expect, it } from "vitest";
import { GET as categoriesRoute } from "@/app/api/employee-app/expense/categories/route";
import { GET as listRoute, POST as submitRoute } from "@/app/api/employee-app/expense/claims/route";
import { POST as cancelRoute } from "@/app/api/employee-app/expense/claims/[id]/cancel/route";
import { POST as photoRoute } from "@/app/api/employee-app/expense/photos/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PermissionDeniedError,
  createExpenseCategory,
  deleteExpenseCategory,
  listAllExpenseCategories,
  setExpenseCategoryActive,
  updateExpenseCategory,
} from "@/lib/expense-categories";
import { decideExpense, listAllExpenses } from "@/lib/expenses";

/** Integration tests (real local Supabase): Expense Categories admin, Employee App routes, claim workflow. */

const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

async function seedAccount(username: string, role: "owner" | "admin") {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password: "Sup3r-Secret!",
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("seed failed");
  const { error: profileError } = await admin.from("profiles").insert({ id: data.user.id, username, role });
  if (profileError) throw profileError;
  return data.user.id as string;
}

async function signedIn(username: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, "Sup3r-Secret!", supabase);
  return supabase;
}

async function ownerClient() {
  const username = unique("owner");
  await seedAccount(username, "owner");
  return signedIn(username);
}

async function adminClient(actions: Array<"create" | "read" | "update" | "delete">) {
  const username = unique("admin");
  const id = await seedAccount(username, "admin");
  const service = createServiceRoleSupabaseClient();
  if (actions.length) {
    const { error } = await service
      .from("permission_grants")
      .insert(actions.map((action) => ({ admin_id: id, resource: "expenses", action, granted: true })));
    if (error) throw error;
  }
  return signedIn(username);
}

async function seedPerson() {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("people").insert({ first_name: "ทดสอบ", last_name: unique("เบิก") }).select("id").single();
  if (error || !data) throw error ?? new Error("seed person failed");
  return { personId: data.id as string, token: await signEmployeeAppAccessToken(data.id) };
}

function authed(url: string, token: string, init: RequestInit = {}): Request {
  return new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
}

function post(path: string, token: string, body: unknown): Request {
  return authed(`http://localhost/api/employee-app/expense/${path}`, token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function uploadPhoto(token: string): Promise<string> {
  const form = new FormData();
  form.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "a.jpg", { type: "image/jpeg" }));
  const res = await photoRoute(authed("http://localhost/x", token, { method: "POST", body: form }));
  expect(res.status).toBe(201);
  return (await res.json()).data.path;
}

async function submit(token: string, categoryId: string, extra: Record<string, unknown> = {}) {
  const photo_paths = "photo_paths" in extra ? extra.photo_paths : [await uploadPhoto(token)];
  return submitRoute(post("claims", token, { category_id: categoryId, amount: 250, description: "ค่าแท็กซี่", photo_paths, ...extra }));
}

describe("Expense Categories (admin)", () => {
  it("creates, edits, deactivates and deletes with the matching permissions", async () => {
    const owner = await ownerClient();
    const name = unique("หมวด");
    const created = await createExpenseCategory(owner, { name });
    expect(created).toMatchObject({ name, isActive: true });

    await expect(createExpenseCategory(owner, { name: name.toUpperCase() })).rejects.toThrow("มีหมวดค่าใช้จ่ายชื่อนี้อยู่แล้ว");

    const renamed = unique("แก้ไข");
    await updateExpenseCategory(owner, created.id, { name: renamed, sortOrder: 5 });
    await setExpenseCategoryActive(owner, created.id, false);
    const row = (await listAllExpenseCategories(owner)).find((c) => c.id === created.id);
    expect(row).toMatchObject({ name: renamed, sortOrder: 5, isActive: false });

    await deleteExpenseCategory(owner, created.id);
    expect((await listAllExpenseCategories(owner)).some((c) => c.id === created.id)).toBe(false);
  });

  it("refuses to delete a category that has claims, and denies missing permissions", async () => {
    const owner = await ownerClient();
    const category = await createExpenseCategory(owner, { name: unique("ใช้แล้ว") });
    const { token } = await seedPerson();
    expect((await submit(token, category.id)).status).toBe(201);
    await expect(deleteExpenseCategory(owner, category.id)).rejects.toThrow("ปิดใช้งานแทน");

    const readOnly = await adminClient(["read"]);
    await expect(createExpenseCategory(readOnly, { name: unique("x") })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(deleteExpenseCategory(readOnly, category.id)).rejects.toBeInstanceOf(PermissionDeniedError);
    const noGrants = await adminClient([]);
    await expect(listAllExpenseCategories(noGrants)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("Employee App expense routes", () => {
  it("lists only active categories and requires a token", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const hidden = await createExpenseCategory(owner, { name: unique("ซ่อนอยู่") });
    await setExpenseCategoryActive(owner, hidden.id, false);
    const shown = await createExpenseCategory(owner, { name: unique("แสดง") });

    const ids = (await (await categoriesRoute(authed("http://localhost/x", token))).json()).data.map((c: { id: string }) => c.id);
    expect(ids).toContain(shown.id);
    expect(ids).not.toContain(hidden.id);
    expect((await categoriesRoute(new Request("http://localhost/x"))).status).toBe(401);
  });

  it("saves a claim with a photo, is idempotent, and lists it", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("เดินทาง") });
    const path = await uploadPhoto(token);
    const clientId = crypto.randomUUID();
    const body = { expense_date: "2026-09-20", amount: "1,250.50", photo_paths: [path], client_request_id: clientId };

    const res = await submit(token, category.id, body);
    expect(res.status).toBe(201);
    const created = (await res.json()).data;
    expect(created).toMatchObject({ status: "pending", expenseDate: "2026-09-20", amount: 1250.5, categoryId: category.id });
    expect(created.photoUrls).toHaveLength(1);

    const again = await submit(token, category.id, body);
    expect((await again.json()).data.id).toBe(created.id);

    const mine = (await (await listRoute(authed("http://localhost/x", token))).json()).data;
    expect(mine.filter((c: { id: string }) => c.id === created.id)).toHaveLength(1);
  });

  it("rejects a claim without a photo, and other invalid input", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const other = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("ตรวจ") });
    const inactive = await createExpenseCategory(owner, { name: unique("ปิด") });
    await setExpenseCategoryActive(owner, inactive.id, false);

    expect((await submit(token, category.id, { photo_paths: [] })).status).toBe(400);
    expect((await submitRoute(post("claims", token, { category_id: category.id, amount: 5, description: "x" }))).status).toBe(400); // no photos key
    expect((await submit(token, category.id, { amount: 0 })).status).toBe(400);
    expect((await submit(token, category.id, { amount: null })).status).toBe(400);
    expect((await submit(token, category.id, { expense_date: "2999-01-01" })).status).toBe(400);
    expect((await submit(token, category.id, { description: " " })).status).toBe(400);
    expect((await submit(token, crypto.randomUUID())).status).toBe(422);
    expect((await submit(token, inactive.id)).status).toBe(422);
    expect((await submit(token, category.id, { photo_paths: [`${other.personId}/${crypto.randomUUID()}.jpg`] })).status).toBe(422);
    expect((await submit(token, category.id, { photo_paths: [`${crypto.randomUUID()}/x.jpg`] })).status).toBe(422);
  });

  it("cancels only while pending and only your own", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const intruder = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("ยกเลิก") });
    const created = (await (await submit(token, category.id)).json()).data;
    const cancel = (t: string) => cancelRoute(post(`claims/${created.id}/cancel`, t, {}), { params: Promise.resolve({ id: created.id }) });

    expect((await cancel(intruder.token)).status).toBe(422);
    const ok = await cancel(token);
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toMatchObject({ status: "cancelled" });
    expect((await cancel(token)).status).toBe(422);
  });
});

describe("Expense approval (admin)", () => {
  async function submitOne(token: string, categoryId: string) {
    return (await (await submit(token, categoryId, { amount: 1250 })).json()).data as { id: string };
  }

  it("approves with an optional note and shows the decision to the Employee", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("อนุมัติ") });
    const created = await submitOne(token, category.id);

    const approved = await decideExpense(owner, created.id, "approved", " ตามใบเสร็จ ");
    expect(approved).toMatchObject({ status: "approved", decisionNote: "ตามใบเสร็จ", amount: 1250, personName: expect.stringContaining("ทดสอบ") });
    expect(approved.decidedAt).toBeTruthy();

    const mine = (await (await listRoute(authed("http://localhost/x", token))).json()).data;
    expect(mine[0]).toMatchObject({ status: "approved", decisionNote: "ตามใบเสร็จ" });
    expect((await listAllExpenses(owner, { status: "approved" })).some((c) => c.id === created.id)).toBe(true);
  });

  it("needs a reason to reject, and a decision is final", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("ไม่อนุมัติ") });
    const created = await submitOne(token, category.id);

    await expect(decideExpense(owner, created.id, "rejected", "  ")).rejects.toThrow("เหตุผล");
    expect(await decideExpense(owner, created.id, "rejected", "ไม่มีใบเสร็จรับเงิน")).toMatchObject({ status: "rejected", decisionNote: "ไม่มีใบเสร็จรับเงิน" });
    await expect(decideExpense(owner, created.id, "approved", null)).rejects.toThrow("ดำเนินการไปแล้ว");
    await expect(decideExpense(owner, crypto.randomUUID(), "approved", null)).rejects.toThrow("ไม่พบ");
  });

  it("cannot decide a claim the Employee already cancelled", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("ยกเลิกก่อน") });
    const created = await submitOne(token, category.id);
    await cancelRoute(post(`claims/${created.id}/cancel`, token, {}), { params: Promise.resolve({ id: created.id }) });
    await expect(decideExpense(owner, created.id, "approved", null)).rejects.toThrow("ดำเนินการไปแล้ว");
  });

  it("requires the update permission to decide and read to list", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const category = await createExpenseCategory(owner, { name: unique("สิทธิ์") });
    const created = await submitOne(token, category.id);

    const readOnly = await adminClient(["read"]);
    await expect(decideExpense(readOnly, created.id, "approved", null)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect((await listAllExpenses(readOnly)).length).toBeGreaterThan(0);
    const noGrants = await adminClient([]);
    await expect(listAllExpenses(noGrants)).rejects.toBeInstanceOf(PermissionDeniedError);
    const updater = await adminClient(["read", "update"]);
    expect(await decideExpense(updater, created.id, "approved", null)).toMatchObject({ status: "approved" });
  });
});
