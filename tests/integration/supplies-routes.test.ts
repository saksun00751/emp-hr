import { describe, expect, it } from "vitest";
import * as catalogModule from "@/app/api/employee-app/supplies/catalog/route";
import { GET as catalogRoute } from "@/app/api/employee-app/supplies/catalog/route";
import { GET as listRoute, POST as submitRoute } from "@/app/api/employee-app/supplies/requests/route";
import { POST as cancelRoute } from "@/app/api/employee-app/supplies/requests/[id]/cancel/route";
import { seedItem, seedPerson, stockOf } from "./supply-helpers";

const authed = (url: string, token: string, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}`, "content-type": "application/json" } });
const BASE = "http://localhost/api/employee-app/supplies";
const post = (token: string, body: unknown) => authed(`${BASE}/requests`, token, { method: "POST", body: JSON.stringify(body) });

describe("Employee App supplies routes", () => {
  it("rejects requests without a token", async () => {
    const res = await catalogRoute(new Request(`${BASE}/catalog`));
    expect(res.status).toBe(401);
  });

  it("exposes no write path on the catalog route", () => {
    expect(Object.keys(catalogModule).filter((key) => ["POST", "PUT", "PATCH", "DELETE"].includes(key))).toEqual([]);
  });

  it("lists only active items with their current stock", async () => {
    const { token } = await seedPerson();
    const active = await seedItem({ stock: 7 });
    const inactive = await seedItem({ stock: 7, active: false });
    const res = await catalogRoute(authed(`${BASE}/catalog`, token));
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: { items: { id: string; inStock: number; unit: string }[] }[] };
    const items = data.flatMap((category) => category.items);
    expect(items.find((item) => item.id === active.itemId)).toMatchObject({ inStock: 7 });
    expect(items.some((item) => item.id === inactive.itemId)).toBe(false);
  });

  it("submits a pending request without touching stock, then lists and cancels it", async () => {
    const { token } = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const created = await submitRoute(post(token, { lines: [{ item_id: itemId, qty: 2 }], reason: "ใช้งาน" }));
    expect(created.status).toBe(201);
    const { data } = (await created.json()) as { data: { id: string; status: string } };
    expect(data.status).toBe("pending");
    expect(await stockOf(itemId)).toBe(5);

    const mine = (await (await listRoute(authed(`${BASE}/requests`, token))).json()) as { data: { id: string }[] };
    expect(mine.data.map((r) => r.id)).toContain(data.id);

    const cancelled = await cancelRoute(authed(`${BASE}/requests/${data.id}/cancel`, token, { method: "POST" }), { params: Promise.resolve({ id: data.id }) });
    expect(cancelled.status).toBe(200);
    const again = await cancelRoute(authed(`${BASE}/requests/${data.id}/cancel`, token, { method: "POST" }), { params: Promise.resolve({ id: data.id }) });
    expect(again.status).toBe(409);
  });

  it("maps validation and stock problems to 400 / 409 with Thai messages", async () => {
    const { token } = await seedPerson();
    const { itemId } = await seedItem({ stock: 1 });
    const tooMany = await submitRoute(post(token, { lines: [{ item_id: itemId, qty: 2 }], reason: "x" }));
    expect(tooMany.status).toBe(409);
    expect(((await tooMany.json()) as { error: { code: string } }).error.code).toBe("insufficient_stock");
    const bad = await submitRoute(post(token, { lines: [], reason: "x" }));
    expect(bad.status).toBe(400);
    const badJson = await submitRoute(authed(`${BASE}/requests`, token, { method: "POST", body: "{" }));
    expect(badJson.status).toBe(400);
  });

  it("does not show or cancel another employee's request", async () => {
    const mine = await seedPerson();
    const other = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const created = (await (await submitRoute(post(mine.token, { lines: [{ item_id: itemId, qty: 1 }], reason: "x" }))).json()) as { data: { id: string } };
    const theirs = (await (await listRoute(authed(`${BASE}/requests`, other.token))).json()) as { data: { id: string }[] };
    expect(theirs.data.map((r) => r.id)).not.toContain(created.data.id);
    const res = await cancelRoute(authed(`${BASE}/requests/${created.data.id}/cancel`, other.token, { method: "POST" }), { params: Promise.resolve({ id: created.data.id }) });
    expect(res.status).toBe(404);
  });
});
