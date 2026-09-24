import { describe, expect, it } from "vitest";
import { GET as myDepotsRoute } from "@/app/api/employee-app/fuel/my-depots/route";
import { GET as historyRoute, POST as receiptsRoute } from "@/app/api/employee-app/fuel/depot-receipts/route";
import { POST as photosRoute } from "@/app/api/employee-app/fuel/photos/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { saveDepot } from "@/lib/fuel/depots";
import { ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

/** HTTP contract of POST/GET /fuel/depot-receipts. Rules are covered in fuel-app-receipts.test.ts. */
const BASE = "http://localhost/api/employee-app/fuel";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const authed = (url: string, token: string, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });

async function setup(opts: { opening?: number; capacity?: number } = {}) {
  const { supabase } = await ownerSession();
  const fuelTypeId = await seedFuelType();
  const personId = await seedPerson();
  const make = (keepers: string[], opening = 0, capacity = 10000) =>
    saveDepot(supabase, {
      name: unique("คลัง"), fuelTypeId, capacityLitres: capacity, lowStockLitres: 500,
      openingBalanceLitres: opening, isActive: true, keeperPersonIds: keepers,
    });
  const depotId = await make([personId], opts.opening ?? 0, opts.capacity ?? 10000);
  return { supabase, personId, depotId, make, token: await signEmployeeAppAccessToken(personId) };
}

async function upload(token: string): Promise<string> {
  const form = new FormData();
  form.set("photo", new File([PNG], "a.png", { type: "image/png" }));
  const response = await photosRoute(authed(`${BASE}/photos`, token, { method: "POST", body: form }));
  return (await response.json()).data.path;
}

const post = (token: string, body: unknown) =>
  receiptsRoute(
    authed(`${BASE}/depot-receipts`, token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  );

const body = (ctx: Awaited<ReturnType<typeof setup>>, photoPaths: string[], overrides: Record<string, unknown> = {}) => ({
  depot_id: ctx.depotId,
  litres: 3000,
  unit_price: 31.5,
  supplier_name: "ปตท.",
  document_no: "INV-123",
  photo_paths: photoPaths,
  note: null,
  client_request_id: crypto.randomUUID(),
  ...overrides,
});

const errorOf = async (response: Response) => (await response.json()).error;

describe("depot-receipts routes: auth", () => {
  it("returns 401 without a token", async () => {
    for (const call of [
      () => historyRoute(new Request(`${BASE}/depot-receipts`)),
      () => receiptsRoute(new Request(`${BASE}/depot-receipts`, { method: "POST", body: "{}" })),
    ]) {
      const response = await call();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "missing_token", message: expect.any(String) } });
    }
  });
});

describe("POST /fuel/depot-receipts", () => {
  it("returns 201 first, then 200 with the same record on retry", async () => {
    const ctx = await setup({ opening: 1500 });
    const payload = body(ctx, [await upload(ctx.token)]);

    const first = await post(ctx.token, payload);
    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created).toEqual({
      data: {
        id: expect.any(String),
        receivedAt: expect.stringMatching(/Z$/),
        depotId: ctx.depotId,
        depotName: expect.any(String),
        fuelTypeName: expect.any(String),
        litres: 3000,
        unitPrice: 31.5,
        totalAmount: 94500,
        supplierName: "ปตท.",
        documentNo: "INV-123",
        photoUrls: [expect.stringMatching(/^http/)],
        note: null,
      },
    });

    const retry = await post(ctx.token, payload);
    expect(retry.status).toBe(200);
    expect((await retry.json()).data.id).toBe(created.data.id);

    const mine = await (await myDepotsRoute(authed(`${BASE}/my-depots`, ctx.token))).json();
    expect(mine.data[0].balanceLitres).toBe(4500);
  });

  it("returns 403 not_depot_keeper for a non-keeper and for a depot the caller does not keep", async () => {
    const ctx = await setup();
    const stranger = await signEmployeeAppAccessToken(await seedPerson());
    const response = await post(stranger, body(ctx, [await upload(stranger)]));
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toEqual({ code: "not_depot_keeper", message: "คุณไม่ได้เป็นผู้ดูแลคลังนี้" });

    // keeps a depot, but not this one
    const other = await setup();
    const notMine = await post(other.token, body(ctx, [await upload(other.token)]));
    expect(notMine.status).toBe(403);
    expect((await errorOf(notMine)).code).toBe("not_depot_keeper");
  });

  it("returns 400 for malformed bodies and bad JSON", async () => {
    const ctx = await setup();
    const bad = await post(ctx.token, { depot_id: "nope" });
    expect(bad.status).toBe(400);
    expect((await errorOf(bad)).code).toBe("invalid_request");

    const notJson = await receiptsRoute(authed(`${BASE}/depot-receipts`, ctx.token, { method: "POST", body: "{" }));
    expect(notJson.status).toBe(400);
    expect((await errorOf(notJson)).code).toBe("invalid_json");
  });

  it("returns 422 with a code for each rule", async () => {
    const ctx = await setup({ opening: 900, capacity: 1000 });
    const photo = await upload(ctx.token);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ litres: 0 }, "invalid_request"],
      [{ unit_price: -1 }, "invalid_request"],
      [{ supplier_name: "x".repeat(201) }, "invalid_request"],
      [{ photo_paths: [] }, "photo_required"],
      [{ photo_paths: [photo, await upload(ctx.token), await upload(ctx.token), await upload(ctx.token)] }, "too_many_photos"],
      [{ photo_paths: [`app/${ctx.personId}/${crypto.randomUUID()}.png`] }, "photo_not_found"],
      [{ litres: 200 }, "FUEL_OVER_CAPACITY"],
    ];
    for (const [overrides, code] of cases) {
      const response = await post(ctx.token, body(ctx, [photo], overrides));
      expect(response.status, code).toBe(422);
      expect(await errorOf(response), code).toEqual({ code, message: expect.any(String) });
    }
  });

  it("returns 422 duplicate_request for another person's client_request_id", async () => {
    const a = await setup();
    const b = await setup();
    const payload = body(a, [await upload(a.token)]);
    expect((await post(a.token, payload)).status).toBe(201);
    const response = await post(b.token, { ...body(b, [await upload(b.token)]), client_request_id: payload.client_request_id });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe("duplicate_request");
  });
});

describe("GET /fuel/depot-receipts", () => {
  it("lists the caller's receipts with a summary and never another employee's", async () => {
    const ctx = await setup();
    const other = await setup();
    for (const litres of [100, 200]) {
      expect((await post(ctx.token, body(ctx, [await upload(ctx.token)], { litres, unit_price: 30 }))).status).toBe(201);
    }
    expect((await post(other.token, body(other, [await upload(other.token)]))).status).toBe(201);

    const response = await historyRoute(authed(`${BASE}/depot-receipts`, ctx.token));
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.data).toEqual({
      month: expect.stringMatching(/^\d{4}-\d{2}$/),
      summary: { totalLitres: 300, totalAmount: 9000, count: 2 },
      items: [expect.objectContaining({ litres: 200, unitPrice: 30, totalAmount: 6000 }), expect.objectContaining({ litres: 100 })],
    });
    expect(json.data.items.every((i: { depotId: string }) => i.depotId === ctx.depotId)).toBe(true);
    // a stranger sees nothing of it
    const stranger = await signEmployeeAppAccessToken(await seedPerson());
    expect((await (await historyRoute(authed(`${BASE}/depot-receipts`, stranger))).json()).data.items).toEqual([]);

    const empty = await (await historyRoute(authed(`${BASE}/depot-receipts?month=2020-01`, ctx.token))).json();
    expect(empty.data).toEqual({ month: "2020-01", summary: { totalLitres: 0, totalAmount: 0, count: 0 }, items: [] });
  });

  it("returns 400 for a bad month", async () => {
    const ctx = await setup();
    const response = await historyRoute(authed(`${BASE}/depot-receipts?month=2026-13`, ctx.token));
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_request");
  });
});
