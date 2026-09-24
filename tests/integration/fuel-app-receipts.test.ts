import { describe, expect, it } from "vitest";
import { getDepot, saveDepot } from "@/lib/fuel/depots";
import { uploadFuelAppPhoto } from "@/lib/fuel/app-photos";
import {
  createAppReceipt,
  listAppReceipts,
  parseCreateAppReceiptBody,
  type CreateAppReceiptInput,
} from "@/lib/fuel/app-receipts";
import { listKeptDepots } from "@/lib/fuel/app-keepers";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const photo = (personId: string) => uploadFuelAppPhoto(personId, new File([PNG], "a.png", { type: "image/png" }));

/** A keeper of one depot, plus helpers to make more depots. */
async function setup(opts: { opening?: number; capacity?: number } = {}) {
  const { supabase } = await ownerSession();
  const fuelTypeId = await seedFuelType();
  const personId = await seedPerson();
  const make = (keepers: string[] | null, openingBalanceLitres = 0, capacityLitres = 1000) =>
    saveDepot(supabase, {
      name: unique("คลัง"),
      fuelTypeId,
      capacityLitres,
      lowStockLitres: 10,
      openingBalanceLitres,
      isActive: true,
      keeperPersonIds: keepers,
    });
  const depotId = await make([personId], opts.opening ?? 0, opts.capacity ?? 1000);
  return { supabase, personId, depotId, make };
}

async function input(
  ctx: { personId: string; depotId: string },
  overrides: Partial<CreateAppReceiptInput> = {}
): Promise<CreateAppReceiptInput> {
  return {
    depotId: ctx.depotId,
    litres: 300,
    unitPrice: 31.5,
    supplierName: "ปตท.",
    documentNo: "INV-123",
    photoPaths: [await photo(ctx.personId)],
    note: null,
    clientRequestId: crypto.randomUUID(),
    ...overrides,
  };
}

const balance = async (ctx: { supabase: Awaited<ReturnType<typeof ownerSession>>["supabase"] }, id: string) =>
  (await getDepot(ctx.supabase, id))?.balanceLitres;

describe("listKeptDepots", () => {
  it("returns only active depots the caller keeps", async () => {
    const ctx = await setup();
    const other = await ctx.make([await seedPerson()]);
    const inactive = await ctx.make([ctx.personId]);
    await createServiceRoleSupabaseClient().from("fuel_depots").update({ is_active: false }).eq("id", inactive);
    const ids = (await listKeptDepots(ctx.personId)).map((d) => d.id);
    expect(ids).toEqual([ctx.depotId]);
    expect(ids).not.toContain(other);
    expect(await listKeptDepots(await seedPerson())).toEqual([]);
  });
});

describe("createAppReceipt", () => {
  it("receives fuel with price and returns the record", async () => {
    const ctx = await setup({ opening: 100 });
    const { record, created } = await createAppReceipt(ctx.personId, await input(ctx, { note: "ทดสอบ" }));
    expect(created).toBe(true);
    expect(record).toMatchObject({
      depotId: ctx.depotId,
      litres: 300,
      unitPrice: 31.5,
      totalAmount: 9450,
      supplierName: "ปตท.",
      documentNo: "INV-123",
      note: "ทดสอบ",
    });
    expect(record.photoUrls).toHaveLength(1);
    expect(record.fuelTypeName).not.toBe("");
    expect(await balance(ctx, ctx.depotId)).toBe(400);

    const { data } = await createServiceRoleSupabaseClient()
      .from("fuel_receipts")
      .select("recorded_via, created_by_person, created_by, attachment_path, extra_attachment_paths")
      .eq("id", record.id)
      .single();
    expect(data).toMatchObject({ recorded_via: "app", created_by_person: ctx.personId, created_by: null, extra_attachment_paths: [] });
  });

  it("stores up to three photos (first + extras) and normalises text and precision", async () => {
    const ctx = await setup();
    const photos = await Promise.all([1, 2, 3].map(() => photo(ctx.personId)));
    const { record } = await createAppReceipt(
      ctx.personId,
      await input(ctx, { photoPaths: photos, litres: 10.006, unitPrice: 1.23456, supplierName: "   ", documentNo: "  D-1 ", note: "" })
    );
    expect(record).toMatchObject({ litres: 10.01, unitPrice: 1.2346, supplierName: null, documentNo: "D-1", note: null });
    expect(record.photoUrls).toHaveLength(3);
  });

  it("a keeper of several depots may receive into any; a co-keeper too", async () => {
    const ctx = await setup();
    const second = await ctx.make([ctx.personId, await seedPerson()]);
    const { record } = await createAppReceipt(ctx.personId, await input(ctx, { depotId: second }));
    expect(record.depotId).toBe(second);
  });

  it("refuses a depot the caller does not keep, even when they keep another (403)", async () => {
    const ctx = await setup();
    const notMine = await ctx.make([await seedPerson()]);
    await expect(createAppReceipt(ctx.personId, await input(ctx, { depotId: notMine }))).rejects.toMatchObject({
      code: "not_depot_keeper",
      status: 403,
    });
    const stranger = await seedPerson();
    await expect(createAppReceipt(stranger, await input({ ...ctx, personId: stranger }))).rejects.toMatchObject({
      code: "not_depot_keeper",
      status: 403,
    });
    expect(await balance(ctx, notMine)).toBe(0);
  });

  it("applies the value rules (422 invalid_request)", async () => {
    const ctx = await setup();
    for (const overrides of [
      { litres: 0 }, { litres: -1 }, { litres: 0.001 }, { litres: Number.NaN }, { litres: 10_000_000 },
      { unitPrice: -0.01 }, { unitPrice: Number.POSITIVE_INFINITY }, { unitPrice: 100_000 },
      { supplierName: "x".repeat(201) }, { documentNo: "x".repeat(101) }, { note: "x".repeat(501) },
    ] as Array<Partial<CreateAppReceiptInput>>) {
      await expect(createAppReceipt(ctx.personId, await input(ctx, overrides)), JSON.stringify(overrides)).rejects.toMatchObject({
        code: "invalid_request",
        status: 422,
      });
    }
    // zero price is allowed
    expect((await createAppReceipt(ctx.personId, await input(ctx, { unitPrice: 0 }))).record.totalAmount).toBe(0);
  });

  it("applies the photo rules", async () => {
    const ctx = await setup();
    const reject = (overrides: Partial<CreateAppReceiptInput>, code: string) =>
      input(ctx, overrides).then((i) => expect(createAppReceipt(ctx.personId, i)).rejects.toMatchObject({ code }));
    await reject({ photoPaths: [] }, "photo_required");
    await reject({ photoPaths: await Promise.all([1, 2, 3, 4].map(() => photo(ctx.personId))) }, "too_many_photos");
    await reject({ photoPaths: [`app/${ctx.personId}/${crypto.randomUUID()}.jpg`] }, "photo_not_found");
    await reject({ photoPaths: [await photo(await seedPerson())] }, "photo_not_found");
  });

  it("rejects over capacity and an inactive depot with the Thai message, changing nothing", async () => {
    const ctx = await setup({ opening: 900, capacity: 1000 });
    await expect(createAppReceipt(ctx.personId, await input(ctx, { litres: 200 }))).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
      message: expect.stringContaining("จะเกินความจุ"),
    });
    expect(await balance(ctx, ctx.depotId)).toBe(900);
    await createServiceRoleSupabaseClient().from("fuel_depots").update({ is_active: false }).eq("id", ctx.depotId);
    await expect(createAppReceipt(ctx.personId, await input(ctx, { litres: 1 }))).rejects.toMatchObject({ code: "FUEL_DEPOT_INACTIVE" });
  });

  it("allows a duplicate document number", async () => {
    const ctx = await setup();
    await createAppReceipt(ctx.personId, await input(ctx, { documentNo: "SAME" }));
    await expect(createAppReceipt(ctx.personId, await input(ctx, { documentNo: "SAME" }))).resolves.toMatchObject({ created: true });
  });

  it("is idempotent, and a retry is not re-judged", async () => {
    const ctx = await setup({ opening: 0, capacity: 500 });
    const body = await input(ctx, { litres: 400 });
    const first = await createAppReceipt(ctx.personId, body);
    const retry = await createAppReceipt(ctx.personId, body);
    expect(retry.created).toBe(false);
    expect(retry.record.id).toBe(first.record.id);
    expect(await balance(ctx, ctx.depotId)).toBe(400);
    // now 400/500: a new 400 would overflow, but the retry still returns the original
    expect((await createAppReceipt(ctx.personId, body)).record.id).toBe(first.record.id);
  });

  it("survives concurrent retries of one request", async () => {
    const ctx = await setup();
    const body = await input(ctx);
    const results = await Promise.all(Array.from({ length: 5 }, () => createAppReceipt(ctx.personId, body)));
    expect(new Set(results.map((r) => r.record.id)).size).toBe(1);
    expect(await balance(ctx, ctx.depotId)).toBe(300);
  });

  it("refuses another person's client_request_id with duplicate_request", async () => {
    const a = await setup();
    const b = await setup();
    const body = await input(a);
    await createAppReceipt(a.personId, body);
    await expect(
      createAppReceipt(b.personId, { ...(await input(b)), clientRequestId: body.clientRequestId })
    ).rejects.toMatchObject({ code: "duplicate_request", status: 422 });
  });

  it("validates the body structure (400)", () => {
    const ok = {
      depot_id: crypto.randomUUID(), litres: 3000, unit_price: 31.5, photo_paths: ["x"],
      client_request_id: crypto.randomUUID(),
    };
    expect(parseCreateAppReceiptBody({ ...ok, supplier_name: "ปตท.", document_no: "1", note: "n" })).toMatchObject({
      litres: 3000, unitPrice: 31.5, supplierName: "ปตท.", documentNo: "1", note: "n",
    });
    expect(parseCreateAppReceiptBody(ok)).toMatchObject({ supplierName: null, documentNo: null, note: null });
    for (const bad of [
      null, [], { ...ok, depot_id: "nope" }, { ...ok, client_request_id: 5 }, { ...ok, litres: "1" }, { ...ok, unit_price: null },
      { ...ok, unit_price: undefined }, { ...ok, photo_paths: "x" }, { ...ok, photo_paths: [1] }, { ...ok, note: 5 },
      { ...ok, supplier_name: {} },
    ]) {
      expect(() => parseCreateAppReceiptBody(bad)).toThrow(expect.objectContaining({ code: "invalid_request", status: 400 }));
    }
  });
});

describe("listAppReceipts", () => {
  it("lists only the caller's receipts with a month summary, newest first", async () => {
    const ctx = await setup();
    const other = await setup();
    await createAppReceipt(ctx.personId, await input(ctx, { litres: 100, unitPrice: 30 }));
    await createAppReceipt(ctx.personId, await input(ctx, { litres: 200, unitPrice: 31 }));
    await createAppReceipt(other.personId, await input(other));

    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    const result = await listAppReceipts(ctx.personId, month);
    expect(result.summary).toEqual({ totalLitres: 300, totalAmount: 9200, count: 2 });
    expect(result.items.map((i) => i.litres)).toEqual([200, 100]);
    expect(await listAppReceipts(ctx.personId, "2020-01")).toEqual({
      month: "2020-01", summary: { totalLitres: 0, totalAmount: 0, count: 0 }, items: [],
    });
  });

  it("does not list back-office receipts", async () => {
    const ctx = await setup();
    const { saveReceipt } = await import("@/lib/fuel/receipts");
    await saveReceipt(ctx.supabase, {
      depotId: ctx.depotId, receivedAt: new Date().toISOString(), litres: 5, unitPrice: 1, supplierName: null,
      documentNo: null, attachmentPath: null, note: null,
    });
    const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
    expect((await listAppReceipts(ctx.personId, month)).items).toEqual([]);
  });
});
