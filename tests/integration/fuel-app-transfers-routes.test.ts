import { describe, expect, it } from "vitest";
import { GET as myDepotsRoute } from "@/app/api/employee-app/fuel/my-depots/route";
import { GET as sourcesRoute } from "@/app/api/employee-app/fuel/transfer-sources/route";
import { GET as historyRoute, POST as transfersRoute } from "@/app/api/employee-app/fuel/transfers/route";
import { POST as photosRoute } from "@/app/api/employee-app/fuel/photos/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { saveDepot, setDepotActive } from "@/lib/fuel/depots";
import { ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

/** HTTP contract of the transfer routes under app/api/employee-app/fuel/*. Rules are covered in fuel-app-transfers.test.ts. */
const BASE = "http://localhost/api/employee-app/fuel";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const authed = (url: string, token: string, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });

async function setup(opts: { truck?: number; truckCapacity?: number; source?: number } = {}) {
  const { supabase } = await ownerSession();
  const fuelTypeId = await seedFuelType();
  const personId = await seedPerson();
  const make = (openingBalanceLitres: number, capacityLitres: number, extra: { keepers?: string[]; typeId?: string } = {}) =>
    saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId: extra.typeId ?? fuelTypeId,
      capacityLitres,
      lowStockLitres: 500,
      openingBalanceLitres,
      isActive: true,
      keeperPersonIds: extra.keepers ?? null,
    });
  const truckDepotId = await make(opts.truck ?? 1500, opts.truckCapacity ?? 6000, { keepers: [personId] });
  const sourceId = await make(opts.source ?? 3000, 10000);
  return { supabase, personId, truckDepotId, sourceId, make, token: await signEmployeeAppAccessToken(personId) };
}

async function upload(token: string): Promise<string> {
  const form = new FormData();
  form.set("photo", new File([PNG], "a.png", { type: "image/png" }));
  const response = await photosRoute(authed(`${BASE}/photos`, token, { method: "POST", body: form }));
  return (await response.json()).data.path;
}

const post = (token: string, body: unknown) =>
  transfersRoute(
    authed(`${BASE}/transfers`, token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  );

const body = (ctx: Awaited<ReturnType<typeof setup>>, photoPaths: string[], overrides: Record<string, unknown> = {}) => ({
  from_depot_id: ctx.sourceId,
  to_depot_id: ctx.truckDepotId,
  litres: 300,
  meter_before: 12480,
  meter_after: 12780,
  photo_paths: photoPaths,
  note: "ทดสอบ",
  client_request_id: crypto.randomUUID(),
  ...overrides,
});

const errorOf = async (response: Response) => (await response.json()).error;

describe("transfer routes: auth", () => {
  it("returns 401 without a token", async () => {
    for (const call of [
      () => myDepotsRoute(new Request(`${BASE}/my-depots`)),
      () => sourcesRoute(new Request(`${BASE}/transfer-sources`)),
      () => historyRoute(new Request(`${BASE}/transfers`)),
      () => transfersRoute(new Request(`${BASE}/transfers`, { method: "POST", body: "{}" })),
    ]) {
      const response = await call();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "missing_token", message: expect.any(String) } });
    }
  });
});

describe("GET /fuel/my-depots", () => {
  it("returns an empty array for a non-keeper", async () => {
    const token = await signEmployeeAppAccessToken(await seedPerson());
    const response = await myDepotsRoute(authed(`${BASE}/my-depots`, token));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [] });
  });

  it("returns the active depots the caller keeps, sorted by name, and no others", async () => {
    const ctx = await setup({ truck: 1500 });
    const second = await ctx.make(10, 100, { keepers: [ctx.personId] });
    const inactive = await ctx.make(10, 100, { keepers: [ctx.personId] });
    await setDepotActive(ctx.supabase, inactive, false);
    const response = await myDepotsRoute(authed(`${BASE}/my-depots`, ctx.token));
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.data.map((d: { id: string }) => d.id).sort()).toEqual([ctx.truckDepotId, second].sort());
    const names = json.data.map((d: { name: string }) => d.name);
    expect(names).toEqual([...names].sort());
    expect(json.data.find((d: { id: string }) => d.id === ctx.truckDepotId)).toEqual({
      id: ctx.truckDepotId,
      name: expect.any(String),
      fuelTypeName: expect.any(String),
      capacityLitres: 6000,
      balanceLitres: 1500,
      lowStockLitres: 500,
      isLow: false,
    });
  });
});

describe("GET /fuel/transfer-sources", () => {
  const url = (depotId: string) => `${BASE}/transfer-sources?depot_id=${depotId}`;

  it("returns 403 not_depot_keeper for a non-keeper and for a depot the caller does not keep", async () => {
    const ctx = await setup();
    const token = await signEmployeeAppAccessToken(await seedPerson());
    for (const t of [token, (await setup()).token]) {
      const response = await sourcesRoute(authed(url(ctx.truckDepotId), t));
      expect(response.status).toBe(403);
      expect(await errorOf(response)).toEqual({ code: "not_depot_keeper", message: "คุณไม่ได้เป็นผู้ดูแลคลังนี้" });
    }
  });

  it("returns 400 without a valid depot_id", async () => {
    const ctx = await setup();
    for (const path of [`${BASE}/transfer-sources`, url("nope")]) {
      const response = await sourcesRoute(authed(path, ctx.token));
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe("invalid_request");
    }
  });

  it("returns same-type depots without the destination", async () => {
    const ctx = await setup();
    const response = await sourcesRoute(authed(url(ctx.truckDepotId), ctx.token));
    expect(response.status).toBe(200);
    const json = await response.json();
    const ids = json.data.map((d: { id: string }) => d.id);
    expect(ids).toContain(ctx.sourceId);
    expect(ids).not.toContain(ctx.truckDepotId);
    expect(json.data.find((d: { id: string }) => d.id === ctx.sourceId)).toEqual({
      id: ctx.sourceId, name: expect.any(String), fuelTypeName: expect.any(String),
      capacityLitres: 10000, balanceLitres: 3000, lowStockLitres: 500, isLow: false,
    });
  });
});

describe("POST /fuel/transfers", () => {
  it("returns 201 first, then 200 with the same record on retry", async () => {
    const ctx = await setup({ truck: 1500, source: 3000 });
    const payload = body(ctx, [await upload(ctx.token)]);

    const first = await post(ctx.token, payload);
    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created).toEqual({
      data: {
        id: expect.any(String),
        transferredAt: expect.stringMatching(/Z$/),
        fromDepotId: ctx.sourceId,
        fromDepotName: expect.any(String),
        toDepotId: ctx.truckDepotId,
        toDepotName: expect.any(String),
        fuelTypeName: expect.any(String),
        litres: 300,
        meterBefore: 12480,
        meterAfter: 12780,
        photoUrls: [expect.stringMatching(/^http/)],
        note: "ทดสอบ",
      },
    });
    expect(JSON.stringify(created)).not.toMatch(/price|amount|cost/i);

    const retry = await post(ctx.token, payload);
    expect(retry.status).toBe(200);
    expect((await retry.json()).data.id).toBe(created.data.id);

    const mine = await (await myDepotsRoute(authed(`${BASE}/my-depots`, ctx.token))).json();
    expect(mine.data[0].balanceLitres).toBe(1800);
  });

  it("accepts litres only: 201 with null meters, then 200 on retry", async () => {
    const ctx = await setup({ truck: 0, source: 3000 });
    const payload = body(ctx, [await upload(ctx.token)], { litres: 250.5, meter_before: undefined, meter_after: undefined });
    const first = await post(ctx.token, payload);
    expect(first.status).toBe(201);
    const created = await first.json();
    console.log("LITRES_ONLY_RESPONSE " + JSON.stringify(created));
    expect(created.data).toMatchObject({ litres: 250.5, meterBefore: null, meterAfter: null });
    const retry = await post(ctx.token, payload);
    expect(retry.status).toBe(200);
    expect((await retry.json()).data.id).toBe(created.data.id);
  });

  it("accepts litres with consistent meters", async () => {
    const ctx = await setup({ truck: 0, source: 3000 });
    const response = await post(ctx.token, body(ctx, [await upload(ctx.token)]));
    expect(response.status).toBe(201);
    expect((await response.json()).data).toMatchObject({ litres: 300, meterBefore: 12480, meterAfter: 12780 });
  });

  it("returns 400 for one meter only, a missing or non-number litres, and the old meters-only body", async () => {
    const ctx = await setup();
    const photo = await upload(ctx.token);
    for (const overrides of [
      { meter_after: undefined },
      { meter_before: undefined },
      { litres: undefined },
      { litres: "300" },
      { litres: null },
      { litres: undefined, meter_before: 12480, meter_after: 12780 },
    ]) {
      const response = await post(ctx.token, body(ctx, [photo], overrides));
      expect(response.status, JSON.stringify(overrides)).toBe(400);
      expect((await errorOf(response)).code).toBe("invalid_request");
    }
  });

  it("returns 403 not_depot_keeper for a destination the caller does not keep, even if they keep another depot", async () => {
    const ctx = await setup();
    const elsewhere = await ctx.make(0, 1000);
    const response = await post(ctx.token, body(ctx, [await upload(ctx.token)], { to_depot_id: elsewhere }));
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("not_depot_keeper");
  });

  it("returns 400 when to_depot_id is missing", async () => {
    const ctx = await setup();
    const { to_depot_id: _omitted, ...rest } = body(ctx, [await upload(ctx.token)]);
    void _omitted;
    const response = await post(ctx.token, rest);
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_request");
  });

  it("returns 403 not_depot_keeper for a non-keeper", async () => {
    const ctx = await setup();
    const stranger = await signEmployeeAppAccessToken(await seedPerson());
    const response = await post(stranger, body(ctx, [await upload(stranger)]));
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("not_depot_keeper");
  });

  it("returns 400 for malformed bodies and bad JSON", async () => {
    const ctx = await setup();
    const bad = await post(ctx.token, { from_depot_id: "nope" });
    expect(bad.status).toBe(400);
    expect((await errorOf(bad)).code).toBe("invalid_request");

    const notJson = await transfersRoute(authed(`${BASE}/transfers`, ctx.token, { method: "POST", body: "{" }));
    expect(notJson.status).toBe(400);
    expect((await errorOf(notJson)).code).toBe("invalid_json");
  });

  it("returns 422 with a code for each rule", async () => {
    const ctx = await setup({ truck: 0, truckCapacity: 500, source: 400 });
    const photo = await upload(ctx.token);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ meter_after: 12480 }, "meter_not_increasing"],
      [{ litres: 0, meter_before: undefined, meter_after: undefined }, "litres_not_positive"],
      [{ litres: 299 }, "litres_mismatch"],
      [{ photo_paths: [] }, "photo_required"],
      [{ photo_paths: [photo, await upload(ctx.token), await upload(ctx.token), await upload(ctx.token)] }, "too_many_photos"],
      [{ photo_paths: [`app/${ctx.personId}/${crypto.randomUUID()}.png`] }, "photo_not_found"],
      [{ from_depot_id: ctx.truckDepotId }, "same_depot"],
      [{ from_depot_id: await ctx.make(0, 100, { typeId: await seedFuelType() }) }, "FUEL_TYPE_MISMATCH"],
      [{ litres: 500, meter_after: 12980 }, "FUEL_INSUFFICIENT"],
      [{ from_depot_id: await ctx.make(900, 1000), litres: 520, meter_after: 13000 }, "FUEL_OVER_CAPACITY"],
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

describe("GET /fuel/transfers", () => {
  it("lists the caller's transfers with a summary and never another employee's", async () => {
    const ctx = await setup({ truck: 0, source: 5000 });
    const other = await setup();
    for (const after of [12680, 12780]) {
      expect((await post(ctx.token, body(ctx, [await upload(ctx.token)], { litres: after - 12480, meter_after: after }))).status).toBe(201);
    }
    expect((await post(other.token, body(other, [await upload(other.token)]))).status).toBe(201);

    const response = await historyRoute(authed(`${BASE}/transfers`, ctx.token));
    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.data).toEqual({
      month: expect.stringMatching(/^\d{4}-\d{2}$/),
      summary: { totalLitres: 500, count: 2 },
      items: [expect.objectContaining({ litres: 300 }), expect.objectContaining({ litres: 200 })],
    });
    expect(json.data.items.every((i: { toDepotId: string }) => i.toDepotId === ctx.truckDepotId)).toBe(true);

    const empty = await (await historyRoute(authed(`${BASE}/transfers?month=2020-01`, ctx.token))).json();
    expect(empty.data).toEqual({ month: "2020-01", summary: { totalLitres: 0, count: 0 }, items: [] });
  });

  it("returns 400 for a bad month", async () => {
    const ctx = await setup();
    const response = await historyRoute(authed(`${BASE}/transfers?month=2026-13`, ctx.token));
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_request");
  });
});
