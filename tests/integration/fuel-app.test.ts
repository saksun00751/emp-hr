import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import {
  createAppIssue,
  listAppDepots,
  listAppHistory,
  listAppVehicles,
  parseCreateAppIssueBody,
  type CreateAppIssueInput,
} from "@/lib/fuel/app-issues";
import { uploadFuelAppPhoto } from "@/lib/fuel/app-photos";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const photo = (personId: string) => uploadFuelAppPhoto(personId, new File([PNG], "a.png", { type: "image/png" }));

async function setup(opening = 100, capacity = 1000) {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: capacity,
    lowStockLitres: 10,
    openingBalanceLitres: opening,
    isActive: true,
  });
  return { supabase, depotId, vehicleId: await seedVehicle(), personId: await seedPerson() };
}

async function input(
  ctx: { depotId: string; vehicleId: string; personId: string },
  overrides: Partial<CreateAppIssueInput> = {}
): Promise<CreateAppIssueInput> {
  return {
    depotId: ctx.depotId,
    vehicleId: ctx.vehicleId,
    litres: null,
    meterBefore: 1000,
    meterAfter: 1040,
    odometer: 20_000,
    photoPaths: [await photo(ctx.personId)],
    note: null,
    clientRequestId: crypto.randomUUID(),
    ...overrides,
  };
}

const balance = async (ctx: Awaited<ReturnType<typeof setup>>) =>
  (await getDepot(ctx.supabase, ctx.depotId))?.balanceLitres;

describe("app depots and vehicles", () => {
  it("lists active depots with balance and no price", async () => {
    const ctx = await setup(100);
    const inactive = await saveDepot(ctx.supabase, {
      name: unique("ปิด"),
      fuelTypeId: await seedFuelType(),
      capacityLitres: 100,
      lowStockLitres: 0,
      openingBalanceLitres: 0,
      isActive: false,
    });
    const depots = await listAppDepots();
    const mine = depots.find((d) => d.id === ctx.depotId);
    expect(mine).toMatchObject({ capacityLitres: 1000, balanceLitres: 100, lowStockLitres: 10, isLow: false });
    expect(depots.some((d) => d.id === inactive)).toBe(false);
    expect(JSON.stringify(depots)).not.toMatch(/price|amount|cost/i);
  });

  it("lists vehicles with isMine first and the latest odometer", async () => {
    const ctx = await setup();
    const admin = createServiceRoleSupabaseClient();
    await admin.from("vehicles").update({ assigned_employee_id: ctx.personId }).eq("id", ctx.vehicleId);
    await createAppIssue(ctx.personId, await input(ctx, { odometer: 555 }));

    const vehicles = await listAppVehicles(ctx.personId);
    expect(vehicles[0]).toMatchObject({ id: ctx.vehicleId, isMine: true, lastOdometer: 555 });
    expect(vehicles[0].lastOdometerAt).toEqual(expect.any(String));
    const other = await listAppVehicles(await seedPerson());
    expect(other.find((v) => v.id === ctx.vehicleId)).toMatchObject({ isMine: false, lastOdometer: 555 });
    expect(other.filter((v) => v.isMine)).toHaveLength(0);
  });
});

describe("createAppIssue", () => {
  it("records and deducts, computing litres from the meters", async () => {
    const ctx = await setup(100);
    const { record, created } = await createAppIssue(ctx.personId, await input(ctx, { meterBefore: 12480, meterAfter: 12525.5 }));
    expect(created).toBe(true);
    expect(record).toMatchObject({ litres: 45.5, meterBefore: 12480, meterAfter: 12525.5, odometer: 20_000, depotId: ctx.depotId });
    expect(record.photoUrls).toHaveLength(1);
    expect(JSON.stringify(record)).not.toMatch(/price|amount|cost/i);
    expect(await balance(ctx)).toBe(54.5);

    const { data } = await createServiceRoleSupabaseClient().from("fuel_issues").select("*").eq("id", record.id).single();
    expect(data).toMatchObject({ recorded_via: "app", created_by_person: ctx.personId, employee_id: ctx.personId, created_by: null });
  });

  it("stores photos 2 and 3 as extra photos", async () => {
    const ctx = await setup(100);
    const paths = [await photo(ctx.personId), await photo(ctx.personId), await photo(ctx.personId)];
    const { record } = await createAppIssue(ctx.personId, await input(ctx, { photoPaths: paths }));
    expect(record.photoUrls).toHaveLength(3);
    const { data } = await createServiceRoleSupabaseClient().from("fuel_issues").select("photo_path, extra_photo_paths").eq("id", record.id).single();
    expect(data).toEqual({ photo_path: paths[0], extra_photo_paths: [paths[1], paths[2]] });
  });

  it("rejects meters that do not increase", async () => {
    const ctx = await setup(100);
    await expect(createAppIssue(ctx.personId, await input(ctx, { meterBefore: 50, meterAfter: 50 }))).rejects.toMatchObject({
      code: "meter_not_increasing",
    });
    await expect(createAppIssue(ctx.personId, await input(ctx, { meterBefore: 50, meterAfter: 40 }))).rejects.toMatchObject({
      code: "meter_not_increasing",
    });
    expect(await balance(ctx)).toBe(100);
  });

  it("requires at least one photo, and at most three", async () => {
    const ctx = await setup(100);
    await expect(createAppIssue(ctx.personId, await input(ctx, { photoPaths: [] }))).rejects.toMatchObject({ code: "photo_required" });
    const four = [await photo(ctx.personId), await photo(ctx.personId), await photo(ctx.personId), await photo(ctx.personId)];
    await expect(createAppIssue(ctx.personId, await input(ctx, { photoPaths: four }))).rejects.toMatchObject({ code: "too_many_photos" });
  });

  it("rejects another employee's photo and a photo that was never uploaded", async () => {
    const ctx = await setup(100);
    const otherPerson = await seedPerson();
    await expect(createAppIssue(ctx.personId, await input(ctx, { photoPaths: [await photo(otherPerson)] }))).rejects.toMatchObject({
      code: "photo_not_found",
    });
    const ghost = `app/${ctx.personId}/${crypto.randomUUID()}.jpg`;
    await expect(createAppIssue(ctx.personId, await input(ctx, { photoPaths: [ghost] }))).rejects.toMatchObject({
      code: "photo_not_found",
    });
    expect(await balance(ctx)).toBe(100);
  });

  it("requires the odometer to exceed the vehicle's last one, from any employee", async () => {
    const ctx = await setup(200);
    const other = await seedPerson();
    await createAppIssue(other, await input({ ...ctx, personId: other }, { odometer: 48_210 }));

    await expect(createAppIssue(ctx.personId, await input(ctx, { odometer: 48_210 }))).rejects.toMatchObject({
      code: "odometer_not_increasing",
      message: "เลขไมล์ต้องมากกว่าครั้งก่อน (48,210 กม.)",
    });
    await expect(createAppIssue(ctx.personId, await input(ctx, { odometer: 100 }))).rejects.toMatchObject({ code: "odometer_not_increasing" });
    await expect(createAppIssue(ctx.personId, await input(ctx, { odometer: 48_300 }))).resolves.toMatchObject({ created: true });
    // odometer is optional
    await expect(createAppIssue(ctx.personId, await input(ctx, { odometer: null }))).resolves.toMatchObject({ created: true });
  });

  it("maps insufficient stock, inactive depot and retired vehicle to FuelError codes", async () => {
    const ctx = await setup(30);
    await expect(createAppIssue(ctx.personId, await input(ctx, { meterBefore: 0, meterAfter: 40 }))).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
      message: expect.stringContaining("ขาดอีก 10.00 ลิตร"),
    });
    await expect(createAppIssue(ctx.personId, await input(ctx, { vehicleId: await seedVehicle(false), meterBefore: 0, meterAfter: 5 }))).rejects.toMatchObject({
      code: "FUEL_VEHICLE_INACTIVE",
    });
    const depot = await getDepot(ctx.supabase, ctx.depotId);
    await saveDepot(ctx.supabase, { ...depot!, isActive: false });
    await expect(createAppIssue(ctx.personId, await input(ctx, { meterBefore: 0, meterAfter: 5 }))).rejects.toMatchObject({
      code: "FUEL_DEPOT_INACTIVE",
    });
  });

  it("is idempotent on client_request_id: same record, one deduction", async () => {
    const ctx = await setup(100);
    const first = await input(ctx);
    const a = await createAppIssue(ctx.personId, first);
    // the retry sends the same odometer, which would now fail the odometer rule if it were re-judged
    const b = await createAppIssue(ctx.personId, first);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.record.id).toBe(a.record.id);
    expect(await balance(ctx)).toBe(60);
  });

  it("does not double-insert when a retry races the original", async () => {
    const ctx = await setup(100);
    const first = await input(ctx, { odometer: null });
    const results = await Promise.all([createAppIssue(ctx.personId, first), createAppIssue(ctx.personId, first)]);
    expect(results[0].record.id).toBe(results[1].record.id);
    expect(await balance(ctx)).toBe(60);
    const { count } = await createServiceRoleSupabaseClient()
      .from("fuel_issues")
      .select("id", { count: "exact", head: true })
      .eq("client_request_id", first.clientRequestId);
    expect(count).toBe(1);
  });

  it("does not let another employee reuse a client_request_id", async () => {
    const ctx = await setup(100);
    const first = await input(ctx);
    await createAppIssue(ctx.personId, first);
    const other = await seedPerson();
    await expect(createAppIssue(other, { ...first, photoPaths: [await photo(other)] })).rejects.toMatchObject({ code: "duplicate_request" });
  });

  it("never overdraws under two concurrent app calls", async () => {
    const ctx = await setup(100);
    const other = await seedPerson();
    const results = await Promise.allSettled([
      createAppIssue(ctx.personId, await input(ctx, { meterBefore: 0, meterAfter: 60, odometer: null })),
      createAppIssue(other, await input({ ...ctx, personId: other }, { meterBefore: 0, meterAfter: 60, odometer: null })),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: "FUEL_INSUFFICIENT" });
    expect(await balance(ctx)).toBe(40);
  });

  it("audits the person who recorded it", async () => {
    const ctx = await setup(100);
    const { record } = await createAppIssue(ctx.personId, await input(ctx));
    const { data } = await createServiceRoleSupabaseClient()
      .from("fuel_audit_log")
      .select("action, changed_by, changed_by_person")
      .eq("table_name", "fuel_issues")
      .eq("row_id", record.id);
    expect(data).toEqual([{ action: "insert", changed_by: null, changed_by_person: ctx.personId }]);
  });
});

describe("parseCreateAppIssueBody", () => {
  const valid = () => ({
    depot_id: crypto.randomUUID(),
    vehicle_id: crypto.randomUUID(),
    meter_before: 1,
    meter_after: 2,
    odometer: 3,
    photo_paths: ["x"],
    note: "hi",
    client_request_id: crypto.randomUUID(),
  });

  it("accepts a valid body", () => {
    expect(parseCreateAppIssueBody(valid())).toMatchObject({ meterBefore: 1, meterAfter: 2, odometer: 3, note: "hi" });
  });

  it.each([
    ["depot_id", "nope"],
    ["vehicle_id", 5],
    ["client_request_id", undefined],
    ["meter_before", "1"],
    ["meter_after", Number.POSITIVE_INFINITY],
    ["odometer", -1],
    ["photo_paths", "x"],
    ["note", "x".repeat(501)],
  ])("rejects a bad %s with invalid_request", (key, value) => {
    expect(() => parseCreateAppIssueBody({ ...valid(), [key]: value })).toThrow(
      expect.objectContaining({ code: "invalid_request", status: 400 })
    );
  });
});

describe("typed litres", () => {
  const typed = { litres: 45.5, meterBefore: null, meterAfter: null, odometer: null };

  it("records the litres without meters or odometer and draws down the depot", async () => {
    const ctx = await setup(500);
    const { record } = await createAppIssue(ctx.personId, await input(ctx, typed));
    expect(record).toMatchObject({ litres: 45.5, meterBefore: null, meterAfter: null, odometer: null });
    expect(await balance(ctx)).toBe(454.5);
  });

  it("still needs a photo", async () => {
    const ctx = await setup(500);
    await expect(createAppIssue(ctx.personId, await input(ctx, { ...typed, photoPaths: [] }))).rejects.toMatchObject({
      code: "photo_required",
    });
  });

  it("rejects zero litres and litres that disagree with the meters", async () => {
    const ctx = await setup(500);
    await expect(createAppIssue(ctx.personId, await input(ctx, { ...typed, litres: 0 }))).rejects.toMatchObject({
      code: "litres_not_positive",
    });
    await expect(createAppIssue(ctx.personId, await input(ctx, { litres: 39 }))).rejects.toMatchObject({
      code: "litres_mismatch",
    });
  });

  it("parses a body with litres only, and rejects one with neither litres nor meters", () => {
    const body = {
      depot_id: crypto.randomUUID(),
      vehicle_id: crypto.randomUUID(),
      litres: 45,
      photo_paths: ["x"],
      client_request_id: crypto.randomUUID(),
    };
    expect(parseCreateAppIssueBody(body)).toMatchObject({ litres: 45, meterBefore: null, meterAfter: null });
    for (const bad of [{ litres: undefined }, { litres: "45" }, { meter_before: 1 }]) {
      expect(() => parseCreateAppIssueBody({ ...body, ...bad })).toThrow(
        expect.objectContaining({ code: "invalid_request", status: 400 })
      );
    }
  });
});

describe("listAppHistory", () => {
  it("returns only the caller's issues, with a summary", async () => {
    const ctx = await setup(500);
    const other = await seedPerson();
    await createAppIssue(other, await input({ ...ctx, personId: other }, { odometer: 9_000, meterAfter: 1010 }));
    const mine1 = await createAppIssue(ctx.personId, await input(ctx, { odometer: 9_100, meterAfter: 1040 })); // 40 L, +100 km
    const mine2 = await createAppIssue(ctx.personId, await input(ctx, { odometer: 9_400, meterAfter: 1010 })); // 10 L, +300 km

    const month = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
    const history = await listAppHistory(ctx.personId, month);
    expect(history.month).toBe(month);
    expect(history.items.map((i) => i.id)).toEqual([mine2.record.id, mine1.record.id]);
    expect(history.summary).toMatchObject({ totalLitres: 50, count: 2, distanceKm: 400, kmPerLitre: 8 });
    expect(history.summary.byDepot).toEqual([{ depotId: ctx.depotId, depotName: expect.any(String), count: 2, litres: 50 }]);
    expect(history.summary.daily.reduce((a, b) => a + b, 0)).toBe(50);
    expect(JSON.stringify(history)).not.toMatch(/price|amount|cost/i);

    expect((await listAppHistory(await seedPerson(), month)).items).toEqual([]);
    expect((await listAppHistory(ctx.personId, "2020-01")).summary.count).toBe(0);
  });
});
