import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import { uploadFuelAppPhoto } from "@/lib/fuel/app-photos";
import {
  createAppTransfer,
  listAppTransfers,
  listTransferSources,
  parseCreateAppTransferBody,
  type CreateAppTransferInput,
} from "@/lib/fuel/app-transfers";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const photo = (personId: string) => uploadFuelAppPhoto(personId, new File([PNG], "a.png", { type: "image/png" }));

/** A keeper (person listed on a depot) plus a source depot of the same fuel type. */
async function setup(opts: { truck?: number; truckCapacity?: number; source?: number } = {}) {
  const { supabase } = await ownerSession();
  const fuelTypeId = await seedFuelType();
  const personId = await seedPerson();
  const make = (openingBalanceLitres: number, capacityLitres = 1000, extra: { keepers?: string[]; typeId?: string; isActive?: boolean } = {}) =>
    saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId: extra.typeId ?? fuelTypeId,
      capacityLitres,
      lowStockLitres: 10,
      openingBalanceLitres,
      isActive: extra.isActive ?? true,
      keeperPersonIds: extra.keepers ?? null,
    });
  const truckDepotId = await make(opts.truck ?? 0, opts.truckCapacity ?? 1000, { keepers: [personId] });
  const sourceId = await make(opts.source ?? 800);
  return { supabase, fuelTypeId, personId, truckDepotId, sourceId, make };
}

async function input(
  ctx: { personId: string; sourceId: string; truckDepotId: string },
  overrides: Partial<CreateAppTransferInput> = {}
): Promise<CreateAppTransferInput> {
  return {
    fromDepotId: ctx.sourceId,
    toDepotId: ctx.truckDepotId,
    litres: 300,
    meterBefore: 1000,
    meterAfter: 1300,
    photoPaths: [await photo(ctx.personId)],
    note: null,
    clientRequestId: crypto.randomUUID(),
    ...overrides,
  };
}

const balance = async (ctx: { supabase: Awaited<ReturnType<typeof ownerSession>>["supabase"] }, id: string) =>
  (await getDepot(ctx.supabase, id))?.balanceLitres;

describe("sources", () => {
  it("lists sources of the same fuel type, active, excluding the destination", async () => {
    const ctx = await setup();
    const inactive = await ctx.make(10, 100, { isActive: false });
    const otherType = await ctx.make(10, 100, { typeId: await seedFuelType() });
    const sources = await listTransferSources(ctx.personId, ctx.truckDepotId);
    const ids = sources.map((d) => d.id);
    expect(ids).toContain(ctx.sourceId);
    expect(ids).not.toContain(ctx.truckDepotId);
    expect(ids).not.toContain(inactive);
    expect(ids).not.toContain(otherType);
    expect(sources.find((d) => d.id === ctx.sourceId)).toMatchObject({ balanceLitres: 800, capacityLitres: 1000 });
    expect(JSON.stringify(sources)).not.toMatch(/price|amount|cost/i);
  });

  it("refuses sources to a non-keeper, and for a depot the caller does not keep, with 403 not_depot_keeper", async () => {
    const ctx = await setup();
    await expect(listTransferSources(await seedPerson(), ctx.truckDepotId)).rejects.toMatchObject({ code: "not_depot_keeper", status: 403 });
    // keeps another depot, but not this one
    const other = await setup();
    await expect(listTransferSources(other.personId, ctx.truckDepotId)).rejects.toMatchObject({ code: "not_depot_keeper", status: 403 });
    await expect(listTransferSources(ctx.personId, crypto.randomUUID())).rejects.toMatchObject({ code: "not_depot_keeper", status: 403 });
  });

  it("stops being a keeper when the admin removes the person from the depot", async () => {
    const ctx = await setup();
    await saveDepot(ctx.supabase, {
      id: ctx.truckDepotId, name: unique("คลัง"), fuelTypeId: ctx.fuelTypeId, capacityLitres: 1000, lowStockLitres: 0,
      openingBalanceLitres: 0, isActive: true, keeperPersonIds: [],
    });
    await expect(listTransferSources(ctx.personId, ctx.truckDepotId)).rejects.toMatchObject({ code: "not_depot_keeper" });
  });

  it("refuses sources for an inactive kept depot with depot_inactive", async () => {
    const ctx = await setup();
    await createServiceRoleSupabaseClient().from("fuel_depots").update({ is_active: false }).eq("id", ctx.truckDepotId);
    await expect(listTransferSources(ctx.personId, ctx.truckDepotId)).rejects.toMatchObject({ code: "depot_inactive", status: 422 });
  });
});

describe("createAppTransfer", () => {
  it("moves stock into a depot the caller keeps and returns the record", async () => {
    const ctx = await setup({ truck: 100, source: 800 });
    const { record, created } = await createAppTransfer(ctx.personId, await input(ctx, { note: "ทดสอบ" }));
    expect(created).toBe(true);
    expect(record).toMatchObject({
      fromDepotId: ctx.sourceId,
      toDepotId: ctx.truckDepotId,
      litres: 300,
      meterBefore: 1000,
      meterAfter: 1300,
      note: "ทดสอบ",
    });
    expect(record.photoUrls).toHaveLength(1);
    expect(record.fuelTypeName).not.toBe("");
    expect(JSON.stringify(record)).not.toMatch(/price|amount|cost/i);
    expect(await balance(ctx, ctx.truckDepotId)).toBe(400);
    expect(await balance(ctx, ctx.sourceId)).toBe(500);

    const { data } = await createServiceRoleSupabaseClient().from("fuel_transfers").select("recorded_via, created_by_person, created_by").eq("id", record.id).single();
    expect(data).toEqual({ recorded_via: "app", created_by_person: ctx.personId, created_by: null });
  });

  it("records a litres-only transfer with null meters", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const { record, created } = await createAppTransfer(ctx.personId, await input(ctx, { litres: 123.456, meterBefore: null, meterAfter: null }));
    expect(created).toBe(true);
    expect(record).toMatchObject({ litres: 123.46, meterBefore: null, meterAfter: null });
    expect(await balance(ctx, ctx.truckDepotId)).toBe(123.46);
  });

  it("accepts litres with consistent meters, rounded to two decimals", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const { record } = await createAppTransfer(ctx.personId, await input(ctx, { litres: 0.3, meterBefore: 0.1, meterAfter: 0.4 }));
    expect(record).toMatchObject({ litres: 0.3, meterBefore: 0.1, meterAfter: 0.4 });
  });

  it("lets a keeper of several depots (and of a second keeper) transfer into any of them", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const second = await ctx.make(0, 1000, { keepers: [ctx.personId, await seedPerson()] });
    const { record } = await createAppTransfer(ctx.personId, await input(ctx, { toDepotId: second }));
    expect(record.toDepotId).toBe(second);
    expect(await balance(ctx, second)).toBe(300);
  });

  it("refuses a destination the caller does not keep, even when they keep another depot (403)", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const notMine = await ctx.make(0);
    await expect(createAppTransfer(ctx.personId, await input(ctx, { toDepotId: notMine }))).rejects.toMatchObject({
      code: "not_depot_keeper",
      status: 403,
    });
    expect(await balance(ctx, notMine)).toBe(0);
  });

  it("rejects a non-keeper before anything else (403)", async () => {
    const ctx = await setup();
    const stranger = await seedPerson();
    await expect(createAppTransfer(stranger, await input({ ...ctx, personId: stranger }))).rejects.toMatchObject({
      code: "not_depot_keeper",
      status: 403,
    });
  });

  it("applies the rules in order", async () => {
    const ctx = await setup({ truck: 0, truckCapacity: 200, source: 500 });
    const reject = (overrides: Partial<CreateAppTransferInput>, code: string) =>
      input(ctx, overrides).then((i) => expect(createAppTransfer(ctx.personId, i)).rejects.toMatchObject({ code }));

    await reject({ meterBefore: 10, meterAfter: 10 }, "meter_not_increasing");
    await reject({ meterBefore: 10, meterAfter: 5 }, "meter_not_increasing");
    await reject({ litres: 0, meterBefore: null, meterAfter: null }, "litres_not_positive");
    await reject({ litres: -5, meterBefore: null, meterAfter: null }, "litres_not_positive");
    await reject({ litres: 299 }, "litres_mismatch");
    await reject({ photoPaths: [] }, "photo_required");
    await reject({ photoPaths: await Promise.all([1, 2, 3, 4].map(() => photo(ctx.personId))) }, "too_many_photos");
    await reject({ photoPaths: [`app/${ctx.personId}/${crypto.randomUUID()}.jpg`] }, "photo_not_found");
    await reject({ photoPaths: [await photo(await seedPerson())] }, "photo_not_found");
    await reject({ fromDepotId: ctx.truckDepotId }, "same_depot");
    await reject({ meterBefore: 0, meterAfter: 300 }, "FUEL_OVER_CAPACITY");
    expect(await balance(ctx, ctx.truckDepotId)).toBe(0);
    expect(await balance(ctx, ctx.sourceId)).toBe(500);
  });

  it("rejects insufficient stock, a different fuel type and an inactive source", async () => {
    const ctx = await setup({ truck: 0, source: 100 });
    await expect(createAppTransfer(ctx.personId, await input(ctx, { litres: 150, meterAfter: 1150 }))).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
    });
    const otherType = await ctx.make(500, 1000, { typeId: await seedFuelType() });
    await expect(createAppTransfer(ctx.personId, await input(ctx, { fromDepotId: otherType }))).rejects.toMatchObject({
      code: "FUEL_TYPE_MISMATCH",
      message: "ชนิดน้ำมันของสองคลังไม่ตรงกัน",
    });
    const inactive = await ctx.make(500, 1000, { isActive: false });
    await expect(createAppTransfer(ctx.personId, await input(ctx, { fromDepotId: inactive }))).rejects.toMatchObject({
      code: "FUEL_DEPOT_INACTIVE",
    });
  });

  it("is idempotent: a retry returns the same record and moves nothing twice", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const body = await input(ctx);
    const first = await createAppTransfer(ctx.personId, body);
    const retry = await createAppTransfer(ctx.personId, body);
    expect(retry.created).toBe(false);
    expect(retry.record.id).toBe(first.record.id);
    expect(await balance(ctx, ctx.truckDepotId)).toBe(300);

    // the retry is not re-judged, even when the stock would no longer allow it
    await createAppTransfer(ctx.personId, await input(ctx, { litres: 500, meterAfter: 1500 }));
    expect((await createAppTransfer(ctx.personId, body)).record.id).toBe(first.record.id);
  });

  it("survives concurrent retries of one request", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const body = await input(ctx);
    const results = await Promise.all(Array.from({ length: 5 }, () => createAppTransfer(ctx.personId, body)));
    expect(new Set(results.map((r) => r.record.id)).size).toBe(1);
    expect(await balance(ctx, ctx.truckDepotId)).toBe(300);
  });

  it("refuses another person's client_request_id with duplicate_request", async () => {
    const a = await setup();
    const b = await setup();
    const body = await input(a);
    await createAppTransfer(a.personId, body);
    await expect(
      createAppTransfer(b.personId, { ...(await input(b)), clientRequestId: body.clientRequestId })
    ).rejects.toMatchObject({ code: "duplicate_request", status: 422 });
  });

  it("validates the body (400)", () => {
    const ok = {
      from_depot_id: crypto.randomUUID(), to_depot_id: crypto.randomUUID(), litres: 1, meter_before: 1, meter_after: 2, photo_paths: ["x"],
      client_request_id: crypto.randomUUID(),
    };
    expect(parseCreateAppTransferBody({ ...ok, note: "  hi " }).note).toBe("hi");
    for (const bad of [
      null, [], { ...ok, from_depot_id: "nope" }, { ...ok, to_depot_id: undefined }, { ...ok, to_depot_id: "nope" }, { ...ok, client_request_id: 5 }, { ...ok, meter_before: "1" },
      { ...ok, meter_after: -1 }, { ...ok, litres: undefined }, { ...ok, litres: "5" }, { ...ok, litres: Infinity }, { ...ok, litres: 10_000_000 },
      { ...ok, meter_before: undefined }, { ...ok, meter_after: null }, { ...ok, photo_paths: "x" }, { ...ok, photo_paths: [1] }, { ...ok, note: "x".repeat(501) },
    ]) {
      expect(() => parseCreateAppTransferBody(bad)).toThrow(expect.objectContaining({ code: "invalid_request", status: 400 }));
    }
  });
});

describe("listAppTransfers", () => {
  it("lists only the caller's transfers with a month summary", async () => {
    const ctx = await setup({ truck: 0, source: 800 });
    const other = await setup({ truck: 0, source: 800 });
    await createAppTransfer(ctx.personId, await input(ctx, { litres: 200, meterAfter: 1200 }));
    await createAppTransfer(ctx.personId, await input(ctx, { litres: 100, meterAfter: 1100 }));
    await createAppTransfer(other.personId, await input(other));

    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    const result = await listAppTransfers(ctx.personId, month);
    expect(result.month).toBe(month);
    expect(result.summary).toEqual({ totalLitres: 300, count: 2 });
    expect(result.items).toHaveLength(2);
    expect(result.items.every((i) => i.toDepotId === ctx.truckDepotId)).toBe(true);
    expect(result.items[0].litres).toBe(100); // newest first
    expect(await listAppTransfers(ctx.personId, "2020-01")).toEqual({ month: "2020-01", summary: { totalLitres: 0, count: 0 }, items: [] });
  });

  it("does not list back-office transfers", async () => {
    const ctx = await setup();
    const { saveTransfer } = await import("@/lib/fuel/transfers");
    await saveTransfer(ctx.supabase, {
      fromDepotId: ctx.sourceId, toDepotId: ctx.truckDepotId, transferredAt: new Date().toISOString(), litres: 5, photoPath: null, note: null,
    });
    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    expect((await listAppTransfers(ctx.personId, month)).items).toEqual([]);
  });
});
