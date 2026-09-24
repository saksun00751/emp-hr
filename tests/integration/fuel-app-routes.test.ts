import { describe, expect, it } from "vitest";
import { GET as depotsRoute } from "@/app/api/employee-app/fuel/depots/route";
import { GET as vehiclesRoute } from "@/app/api/employee-app/fuel/vehicles/route";
import { POST as photosRoute } from "@/app/api/employee-app/fuel/photos/route";
import { GET as historyRoute, POST as issuesRoute } from "@/app/api/employee-app/fuel/issues/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { saveDepot } from "@/lib/fuel/depots";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

/** HTTP contract of app/api/employee-app/fuel/*. Business rules are covered in fuel-app.test.ts. */
const BASE = "http://localhost/api/employee-app/fuel";
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const authed = (url: string, token: string, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });

async function setup(opening = 100) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: 1000,
    lowStockLitres: 10,
    openingBalanceLitres: opening,
    isActive: true,
  });
  const personId = await seedPerson();
  const vehicleId = await seedVehicle();
  await createServiceRoleSupabaseClient().from("vehicles").update({ assigned_employee_id: personId }).eq("id", vehicleId);
  return { depotId, vehicleId, personId, token: await signEmployeeAppAccessToken(personId) };
}

async function upload(token: string) {
  const form = new FormData();
  form.set("photo", new File([PNG], "a.png", { type: "image/png" }));
  const response = await photosRoute(authed(`${BASE}/photos`, token, { method: "POST", body: form }));
  return { response, body: await response.json() };
}

const post = (token: string, body: unknown) =>
  issuesRoute(
    authed(`${BASE}/issues`, token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  );

const issueBody = (ctx: Awaited<ReturnType<typeof setup>>, photoPaths: string[], overrides: Record<string, unknown> = {}) => ({
  depot_id: ctx.depotId,
  vehicle_id: ctx.vehicleId,
  meter_before: 12480,
  meter_after: 12525,
  odometer: 48300,
  photo_paths: photoPaths,
  note: "ทดสอบ",
  client_request_id: crypto.randomUUID(),
  ...overrides,
});

describe("Employee App fuel routes: auth", () => {
  it("returns 401 without a token", async () => {
    for (const call of [
      () => depotsRoute(new Request(`${BASE}/depots`)),
      () => vehiclesRoute(new Request(`${BASE}/vehicles`)),
      () => photosRoute(new Request(`${BASE}/photos`, { method: "POST" })),
      () => historyRoute(new Request(`${BASE}/issues`)),
      () => issuesRoute(new Request(`${BASE}/issues`, { method: "POST", body: "{}" })),
    ]) {
      const response = await call();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: { code: "missing_token", message: expect.any(String) } });
    }
  });
});

describe("GET /fuel/depots and /fuel/vehicles", () => {
  it("returns the pickers", async () => {
    const ctx = await setup();
    const depots = await depotsRoute(authed(`${BASE}/depots`, ctx.token));
    expect(depots.status).toBe(200);
    const depotBody = await depots.json();
    const depot = depotBody.data.find((d: { id: string }) => d.id === ctx.depotId);
    expect(depot).toMatchObject({ capacityLitres: 1000, balanceLitres: 100, lowStockLitres: 10, isLow: false });

    const vehicles = await vehiclesRoute(authed(`${BASE}/vehicles`, ctx.token));
    expect(vehicles.status).toBe(200);
    const vehicleBody = await vehicles.json();
    expect(vehicleBody.data[0]).toMatchObject({ id: ctx.vehicleId, isMine: true, lastOdometer: null, lastOdometerAt: null });
  });
});

describe("POST /fuel/photos", () => {
  it("returns 201 with a path and signed url", async () => {
    const ctx = await setup();
    const { response, body } = await upload(ctx.token);
    expect(response.status).toBe(201);
    expect(body.data.path).toMatch(new RegExp(`^app/${ctx.personId}/[0-9a-f-]{36}\\.png$`));
    expect(body.data.url).toMatch(/^http/);
  });

  it("returns 400 without a photo and 422 for a non-image", async () => {
    const ctx = await setup();
    const empty = await photosRoute(authed(`${BASE}/photos`, ctx.token, { method: "POST", body: new FormData() }));
    expect(empty.status).toBe(400);
    expect((await empty.json()).error.code).toBe("invalid_request");

    const form = new FormData();
    form.set("photo", new File(["x"], "a.txt", { type: "text/plain" }));
    const bad = await photosRoute(authed(`${BASE}/photos`, ctx.token, { method: "POST", body: form }));
    expect(bad.status).toBe(422);
    expect((await bad.json()).error.code).toBe("invalid_photo");
  });
});

describe("POST /fuel/issues", () => {
  it("returns 201 first, then 200 with the same record on retry", async () => {
    const ctx = await setup(100);
    const { body: photo } = await upload(ctx.token);
    const body = issueBody(ctx, [photo.data.path]);

    const first = await post(ctx.token, body);
    expect(first.status).toBe(201);
    const created = await first.json();
    expect(created.data).toMatchObject({ depotId: ctx.depotId, vehicleId: ctx.vehicleId, litres: 45, meterBefore: 12480, meterAfter: 12525, odometer: 48300, note: "ทดสอบ" });
    expect(created.data.photoUrls).toHaveLength(1);
    expect(JSON.stringify(created)).not.toMatch(/price|amount|cost/i);

    const retry = await post(ctx.token, body);
    expect(retry.status).toBe(200);
    expect((await retry.json()).data.id).toBe(created.data.id);

    const depots = await (await depotsRoute(authed(`${BASE}/depots`, ctx.token))).json();
    expect(depots.data.find((d: { id: string }) => d.id === ctx.depotId).balanceLitres).toBe(55);
  });

  it("returns 400 invalid_request for malformed bodies and 400 invalid_json for bad JSON", async () => {
    const ctx = await setup();
    const bad = await post(ctx.token, { depot_id: "nope" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("invalid_request");

    const notJson = await issuesRoute(authed(`${BASE}/issues`, ctx.token, { method: "POST", body: "{" }));
    expect(notJson.status).toBe(400);
    expect((await notJson.json()).error.code).toBe("invalid_json");
  });

  it("returns 422 with the right code for each business rule", async () => {
    const ctx = await setup(30);
    const { body: photo } = await upload(ctx.token);
    const otherPhoto = (await upload(await signEmployeeAppAccessToken(await seedPerson()))).body;
    const expectRule = async (overrides: Record<string, unknown>, photoPaths: string[], code: string) => {
      const response = await post(ctx.token, issueBody(ctx, photoPaths, overrides));
      expect(response.status).toBe(422);
      const json = await response.json();
      expect(json).toEqual({ error: { code, message: expect.any(String) } });
      return json;
    };

    await expectRule({ meter_after: 12480 }, [photo.data.path], "meter_not_increasing");
    await expectRule({}, [], "photo_required");
    await expectRule({}, [otherPhoto.data.path], "photo_not_found");
    await expectRule({ meter_after: 12530 }, [photo.data.path], "FUEL_INSUFFICIENT");

  });

  it("returns 422 odometer_not_increasing with the previous reading in the message", async () => {
    const ctx = await setup(100);
    const { body: p1 } = await upload(ctx.token);
    expect((await post(ctx.token, issueBody(ctx, [p1.data.path], { meter_after: 12490 }))).status).toBe(201);
    const { body: p2 } = await upload(ctx.token);
    const response = await post(ctx.token, issueBody(ctx, [p2.data.path], { meter_after: 12490 }));
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: { code: "odometer_not_increasing", message: "เลขไมล์ต้องมากกว่าครั้งก่อน (48,300 กม.)" },
    });
  });
});

describe("GET /fuel/issues", () => {
  it("returns the caller's history and summary for a month", async () => {
    const ctx = await setup(100);
    const other = await setup(100);
    const { body: p1 } = await upload(ctx.token);
    await post(ctx.token, issueBody(ctx, [p1.data.path], { odometer: null }));
    const { body: p2 } = await upload(other.token);
    await post(other.token, issueBody(other, [p2.data.path], { odometer: null }));

    const month = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    for (const url of [`${BASE}/issues?month=${month}`, `${BASE}/issues`]) {
      const response = await historyRoute(authed(url, ctx.token));
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(json.data.month).toBe(month);
      expect(json.data.items).toHaveLength(1);
      expect(json.data.summary).toMatchObject({ totalLitres: 45, count: 1, distanceKm: 0, kmPerLitre: null });
      expect(json.data.summary.daily.length).toBeGreaterThanOrEqual(28);
    }

    const empty = await historyRoute(authed(`${BASE}/issues?month=2020-02`, ctx.token));
    const emptyJson = await empty.json();
    expect(emptyJson.data.items).toEqual([]);
    expect(emptyJson.data.summary.daily).toHaveLength(29);
  });

  it("returns 400 for a bad month", async () => {
    const ctx = await setup();
    for (const month of ["2026-13", "abc", "2026-9"]) {
      const response = await historyRoute(authed(`${BASE}/issues?month=${month}`, ctx.token));
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("invalid_request");
    }
  });
});
