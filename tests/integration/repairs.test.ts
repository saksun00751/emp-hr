import { describe, expect, it } from "vitest";
import { GET as typesRoute } from "@/app/api/employee-app/repair/types/route";
import { GET as vehiclesRoute } from "@/app/api/employee-app/repair/vehicles/route";
import { GET as listRoute, POST as submitRoute } from "@/app/api/employee-app/repair/requests/route";
import { POST as cancelRoute } from "@/app/api/employee-app/repair/requests/[id]/cancel/route";
import { POST as photoRoute } from "@/app/api/employee-app/repair/photos/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  PermissionDeniedError,
  createRepairType,
  deleteRepairType,
  listAllRepairTypes,
  setRepairTypeActive,
  updateRepairType,
} from "@/lib/repair-types";
import { decideRepair, listAllRepairs } from "@/lib/repairs";

/** Integration tests (real local Supabase): Repair Types admin, Employee App routes, request workflow. */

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
      .insert(actions.map((action) => ({ admin_id: id, resource: "repairs", action, granted: true })));
    if (error) throw error;
  }
  return signedIn(username);
}

async function seedPerson() {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("people").insert({ first_name: "ทดสอบ", last_name: unique("ซ่อม") }).select("id").single();
  if (error || !data) throw error ?? new Error("seed person failed");
  return { personId: data.id as string, token: await signEmployeeAppAccessToken(data.id) };
}

async function seedVehicle(active = true) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("vehicles")
    .insert({ license_plate: unique("กข"), brand: "Isuzu", model: "D-Max", vehicle_type: "pickup", is_active: active })
    .select("id, license_plate")
    .single();
  if (error || !data) throw error ?? new Error("seed vehicle failed");
  return data as { id: string; license_plate: string };
}

function authed(url: string, token: string, init: RequestInit = {}): Request {
  return new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
}

function post(path: string, token: string, body: unknown): Request {
  return authed(`http://localhost/api/employee-app/repair/${path}`, token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Repair Types (admin)", () => {
  it("creates, edits, deactivates and deletes with the matching permissions", async () => {
    const owner = await ownerClient();
    const name = unique("ประเภท");
    const created = await createRepairType(owner, { name });
    expect(created).toMatchObject({ name, isActive: true });

    await expect(createRepairType(owner, { name: name.toUpperCase() })).rejects.toThrow("มีประเภทการซ่อมชื่อนี้อยู่แล้ว");

    const renamed = unique("แก้ไข");
    await updateRepairType(owner, created.id, { name: renamed, sortOrder: 5 });
    await setRepairTypeActive(owner, created.id, false);
    const row = (await listAllRepairTypes(owner)).find((t) => t.id === created.id);
    expect(row).toMatchObject({ name: renamed, sortOrder: 5, isActive: false });

    await deleteRepairType(owner, created.id);
    expect((await listAllRepairTypes(owner)).some((t) => t.id === created.id)).toBe(false);
  });

  it("refuses to delete a type that has requests, and denies missing permissions", async () => {
    const owner = await ownerClient();
    const type = await createRepairType(owner, { name: unique("ใช้แล้ว") });
    const { token } = await seedPerson();
    const res = await submitRoute(post("requests", token, { repair_type_id: type.id, item_name: "เครื่องเจีย", cost: 300, description: "เสียงดัง" }));
    expect(res.status).toBe(201);
    await expect(deleteRepairType(owner, type.id)).rejects.toThrow("ปิดใช้งานแทน");

    const readOnly = await adminClient(["read"]);
    await expect(createRepairType(readOnly, { name: unique("x") })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(deleteRepairType(readOnly, type.id)).rejects.toBeInstanceOf(PermissionDeniedError);
    const noGrants = await adminClient([]);
    await expect(listAllRepairTypes(noGrants)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("Employee App repair routes", () => {
  it("lists only active types and vehicles", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const hidden = await createRepairType(owner, { name: unique("ซ่อนอยู่") });
    await setRepairTypeActive(owner, hidden.id, false);
    const shown = await createRepairType(owner, { name: unique("แสดง") });
    const inactiveVehicle = await seedVehicle(false);
    const vehicle = await seedVehicle();

    const types = (await (await typesRoute(authed("http://localhost/x", token))).json()).data;
    expect(types.map((t: { id: string }) => t.id)).toContain(shown.id);
    expect(types.map((t: { id: string }) => t.id)).not.toContain(hidden.id);

    const vehicles = (await (await vehiclesRoute(authed("http://localhost/x", token))).json()).data;
    expect(vehicles.map((v: { id: string }) => v.id)).toContain(vehicle.id);
    expect(vehicles.map((v: { id: string }) => v.id)).not.toContain(inactiveVehicle.id);
  });

  it("requires a token", async () => {
    expect((await typesRoute(new Request("http://localhost/x"))).status).toBe(401);
  });

  it("submits a vehicle repair with a photo, is idempotent, and lists it", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const type = await createRepairType(owner, { name: unique("รถ") });
    const vehicle = await seedVehicle();

    const form = new FormData();
    form.set("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], "a.jpg", { type: "image/jpeg" }));
    const upload = await photoRoute(authed("http://localhost/x", token, { method: "POST", body: form }));
    expect(upload.status).toBe(201);
    const { path } = (await upload.json()).data;

    const clientId = crypto.randomUUID();
    const body = { repair_type_id: type.id, vehicle_id: vehicle.id, repair_date: "2026-09-20", cost: "450", description: "ยางรั่ว", photo_paths: [path], client_request_id: clientId };
    const first = await submitRoute(post("requests", token, body));
    expect(first.status).toBe(201);
    const created = (await first.json()).data;
    expect(created).toMatchObject({ status: "pending", repairDate: "2026-09-20", cost: 450, vehicleId: vehicle.id, itemName: expect.stringContaining(vehicle.license_plate) });
    expect(created.photoUrls).toHaveLength(1);

    const again = (await (await submitRoute(post("requests", token, body))).json()).data;
    expect(again.id).toBe(created.id);

    const list = (await (await listRoute(authed("http://localhost/x", token))).json()).data;
    expect(list).toHaveLength(1);
  });

  it("validates the submission", async () => {
    const owner = await ownerClient();
    const { token, personId } = await seedPerson();
    const other = await seedPerson();
    const plainType = await createRepairType(owner, { name: unique("ทั่วไป") });
    const base = { description: "เสีย", cost: 500 };

    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id }))).status).toBe(400); // neither vehicle nor item
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, item_name: "x", repair_date: "2999-01-01" }))).status).toBe(400); // future date
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, item_name: "x", cost: "-5" }))).status).toBe(400);
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, item_name: "x", cost: 0 }))).status).toBe(400);
    expect((await submitRoute(post("requests", token, { description: "เสีย", repair_type_id: plainType.id, item_name: "x" }))).status).toBe(400); // no cost
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, vehicle_id: crypto.randomUUID() }))).status).toBe(422); // unknown vehicle
    const defaulted = await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, item_name: "เครื่องเจีย" }));
    expect((await defaulted.json()).data).toMatchObject({ repairDate: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" }), cost: 500, status: "pending" });
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: crypto.randomUUID(), item_name: "x" }))).status).toBe(422);
    expect((await submitRoute(post("requests", token, { ...base, repair_type_id: plainType.id, item_name: "x", photo_paths: [`${other.personId}/${crypto.randomUUID()}.jpg`] }))).status).toBe(422); // someone else's photo
    expect(personId).toBeTruthy();
  });

  it("cancels only while pending and only your own", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const intruder = await seedPerson();
    const type = await createRepairType(owner, { name: unique("ยกเลิก") });
    const created = (await (await submitRoute(post("requests", token, { repair_type_id: type.id, item_name: "สว่าน", cost: 800, description: "หมุนไม่ติด" }))).json()).data;
    const cancel = (t: string) => cancelRoute(post(`requests/${created.id}/cancel`, t, {}), { params: Promise.resolve({ id: created.id }) });

    expect((await cancel(intruder.token)).status).toBe(422);
    const ok = await cancel(token);
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toMatchObject({ status: "cancelled" });
    expect((await cancel(token)).status).toBe(422);
  });
});

describe("Repair approval (admin)", () => {
  async function submitOne(token: string, typeId: string, item: string) {
    const res = await submitRoute(post("requests", token, { repair_type_id: typeId, item_name: item, cost: 1250, description: "เสีย" }));
    return (await res.json()).data as { id: string };
  }

  it("approves with an optional note and lists the decision to the Employee", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const type = await createRepairType(owner, { name: unique("อนุมัติ") });
    const created = await submitOne(token, type.id, "ปั๊มน้ำ");

    const approved = await decideRepair(owner, created.id, "approved", " ตามใบเสนอราคา ");
    expect(approved).toMatchObject({ status: "approved", decisionNote: "ตามใบเสนอราคา", cost: 1250, personName: expect.stringContaining("ทดสอบ") });
    expect(approved.decidedAt).toBeTruthy();

    const mine = (await (await listRoute(authed("http://localhost/x", token))).json()).data;
    expect(mine[0]).toMatchObject({ status: "approved", decisionNote: "ตามใบเสนอราคา" });
    expect((await listAllRepairs(owner, { status: "approved" })).some((r) => r.id === created.id)).toBe(true);
  });

  it("needs a reason to reject, and a decision is final", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const type = await createRepairType(owner, { name: unique("ไม่อนุมัติ") });
    const created = await submitOne(token, type.id, "พัดลม");

    await expect(decideRepair(owner, created.id, "rejected", "  ")).rejects.toThrow("เหตุผล");
    const rejected = await decideRepair(owner, created.id, "rejected", "แพงเกินไป");
    expect(rejected).toMatchObject({ status: "rejected", decisionNote: "แพงเกินไป" });
    await expect(decideRepair(owner, created.id, "approved", null)).rejects.toThrow("ดำเนินการไปแล้ว");
    await expect(decideRepair(owner, crypto.randomUUID(), "approved", null)).rejects.toThrow("ไม่พบ");
  });

  it("cannot decide a request the Employee already cancelled", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const type = await createRepairType(owner, { name: unique("ยกเลิกก่อน") });
    const created = await submitOne(token, type.id, "สว่าน");
    await cancelRoute(post(`requests/${created.id}/cancel`, token, {}), { params: Promise.resolve({ id: created.id }) });
    await expect(decideRepair(owner, created.id, "approved", null)).rejects.toThrow("ดำเนินการไปแล้ว");
  });

  it("requires the update permission", async () => {
    const owner = await ownerClient();
    const { token } = await seedPerson();
    const type = await createRepairType(owner, { name: unique("สิทธิ์") });
    const created = await submitOne(token, type.id, "ค้อน");

    const readOnly = await adminClient(["read"]);
    await expect(decideRepair(readOnly, created.id, "approved", null)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect((await listAllRepairs(readOnly)).some((r) => r.id === created.id)).toBe(true);
    const approver = await adminClient(["read", "update"]);
    expect((await decideRepair(approver, created.id, "approved", null)).status).toBe("approved");
  });
});
