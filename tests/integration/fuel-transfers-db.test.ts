import { describe, expect, it } from "vitest";
import { callFuelRpc, serviceRole } from "@/lib/fuel/access";
import { ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

/** SQL-level tests for fuel_save_transfer / fuel_delete_transfer and the vehicle link (no lib/fuel services). */

async function actorId() {
  return (await ownerSession()).id;
}

async function depot(
  actor: string,
  fuelTypeId: string,
  opts: { opening?: number; capacity?: number; vehicleId?: string | null; active?: boolean; id?: string | null } = {}
) {
  return callFuelRpc<string>("fuel_save_depot", {
    p_actor: actor,
    p_id: opts.id ?? null,
    p_name: unique("คลัง"),
    p_fuel_type_id: fuelTypeId,
    p_capacity: opts.capacity ?? 1000,
    p_low_stock: 0,
    p_opening: opts.opening ?? 0,
    p_is_active: opts.active ?? true,
    p_vehicle_id: opts.vehicleId ?? null,
  });
}

interface TransferArgs {
  actor: string | null;
  from: string;
  to: string;
  litres?: number;
  id?: string | null;
  at?: string;
  meterBefore?: number | null;
  meterAfter?: number | null;
  via?: "admin" | "app";
  person?: string | null;
  requestId?: string | null;
  photo?: string | null;
  extra?: string[];
}

function saveTransfer(a: TransferArgs) {
  return callFuelRpc<string>("fuel_save_transfer", {
    p_actor: a.actor,
    p_id: a.id ?? null,
    p_from: a.from,
    p_to: a.to,
    p_at: a.at ?? "2026-09-20T03:00:00.000Z",
    p_litres: a.litres ?? 100,
    p_meter_before: a.meterBefore ?? null,
    p_meter_after: a.meterAfter ?? null,
    p_photo_path: a.photo ?? null,
    p_extra_photo_paths: a.extra ?? [],
    p_note: null,
    p_via: a.via ?? "admin",
    p_person_actor: a.person ?? null,
    p_client_request_id: a.requestId ?? null,
  });
}

async function balance(depotId: string) {
  const { data } = await serviceRole().from("fuel_depot_balances").select("*").eq("depot_id", depotId).single();
  return {
    balance: Number(data?.balance_litres),
    in: Number(data?.transferred_in_litres),
    out: Number(data?.transferred_out_litres),
  };
}

async function pair(opts: { from?: number; fromCap?: number; to?: number; toCap?: number } = {}) {
  const actor = await actorId();
  const type = await seedFuelType();
  const from = await depot(actor, type, { opening: opts.from ?? 500, capacity: opts.fromCap ?? 1000 });
  const to = await depot(actor, type, { opening: opts.to ?? 0, capacity: opts.toCap ?? 1000 });
  return { actor, type, from, to };
}

describe("fuel transfers (database)", () => {
  it("moves stock from the source to the destination", async () => {
    const { actor, from, to } = await pair();
    await saveTransfer({ actor, from, to, litres: 120 });
    expect(await balance(from)).toEqual({ balance: 380, in: 0, out: 120 });
    expect(await balance(to)).toEqual({ balance: 120, in: 120, out: 0 });
  });

  it("rejects a source that lacks the litres and a destination that would overflow", async () => {
    const { actor, from, to } = await pair({ from: 50, to: 0, toCap: 80 });
    await expect(saveTransfer({ actor, from, to, litres: 60 })).rejects.toMatchObject({ code: "FUEL_INSUFFICIENT" });
    const full = await pair({ from: 500, to: 0, toCap: 80 });
    await expect(saveTransfer({ actor: full.actor, from: full.from, to: full.to, litres: 100 })).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
    });
    expect((await balance(full.from)).balance).toBe(500);
  });

  it("rejects the same depot, mismatched fuel types and inactive depots", async () => {
    const { actor, from, to } = await pair();
    await expect(saveTransfer({ actor, from, to: from })).rejects.toMatchObject({ code: "FUEL_SAME_DEPOT" });

    const other = await depot(actor, await seedFuelType(), { opening: 0 });
    await expect(saveTransfer({ actor, from, to: other })).rejects.toMatchObject({ code: "FUEL_TYPE_MISMATCH" });

    const type = await seedFuelType();
    const a = await depot(actor, type, { opening: 100 });
    const inactive = await depot(actor, type, { active: false });
    await expect(saveTransfer({ actor, from: a, to: inactive })).rejects.toMatchObject({ code: "FUEL_DEPOT_INACTIVE" });
    await expect(saveTransfer({ actor, from: inactive, to: a })).rejects.toMatchObject({ code: "FUEL_DEPOT_INACTIVE" });
  });

  it("enforces the meters constraint", async () => {
    const { actor, from, to } = await pair();
    await saveTransfer({ actor, from, to, litres: 30, meterBefore: 100, meterAfter: 130 });
    await expect(
      saveTransfer({ actor, from, to, litres: 30, meterBefore: 100, meterAfter: 140 })
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      saveTransfer({ actor, from, to, litres: 30, meterBefore: 100, meterAfter: null })
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("is idempotent on client_request_id, including a concurrent race", async () => {
    const { actor, from, to } = await pair({ from: 500 });
    const requestId = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => saveTransfer({ actor, from, to, litres: 50, requestId }))
    );
    expect(new Set(results).size).toBe(1);
    const { count } = await serviceRole()
      .from("fuel_transfers")
      .select("id", { count: "exact", head: true })
      .eq("client_request_id", requestId);
    expect(count).toBe(1);
    expect((await balance(to)).balance).toBe(50);
    expect(await saveTransfer({ actor, from, to, litres: 50, requestId })).toBe(results[0]);
  });

  it("is idempotent when the twin request targets other depots (unique index backstop)", async () => {
    const { actor, from, to } = await pair();
    const type = await seedFuelType();
    const otherFrom = await depot(actor, type, { opening: 500 });
    const otherTo = await depot(actor, type);
    const requestId = crypto.randomUUID();
    const [a, b] = await Promise.all([
      saveTransfer({ actor, from, to, litres: 10, requestId }),
      saveTransfer({ actor, from: otherFrom, to: otherTo, litres: 10, requestId }),
    ]);
    expect(a).toBe(b);
  });

  it("never overdraws the source under concurrent transfers", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const from = await depot(actor, type, { opening: 100 });
    const to1 = await depot(actor, type);
    const to2 = await depot(actor, type);
    const to3 = await depot(actor, type);
    const settled = await Promise.allSettled([
      saveTransfer({ actor, from, to: to1, litres: 60 }),
      saveTransfer({ actor, from, to: to2, litres: 60 }),
      saveTransfer({ actor, from, to: to3, litres: 60 }),
    ]);
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(settled.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.code === "FUEL_INSUFFICIENT")).toBe(true);
    expect((await balance(from)).balance).toBe(40);
  });

  it("edits a transfer and re-checks both depots", async () => {
    const { actor, from, to } = await pair({ from: 100, to: 0, toCap: 200 });
    const id = await saveTransfer({ actor, from, to, litres: 40 });
    await saveTransfer({ actor, id, from, to, litres: 90 });
    expect(await balance(to)).toMatchObject({ balance: 90 });
    await expect(saveTransfer({ actor, id, from, to, litres: 101 })).rejects.toMatchObject({ code: "FUEL_INSUFFICIENT" });
    // moving to a different destination releases the old one
    const dest2 = await depot(actor, (await serviceRole().from("fuel_depots").select("fuel_type_id").eq("id", from).single()).data!.fuel_type_id);
    await saveTransfer({ actor, id, from, to: dest2, litres: 90 });
    expect((await balance(to)).balance).toBe(0);
    expect((await balance(dest2)).balance).toBe(90);
  });

  it("deleting restores balances, and is rejected when it would break a range", async () => {
    const { actor, type, from, to } = await pair({ from: 100, to: 0 });
    const id = await saveTransfer({ actor, from, to, litres: 60 });
    await callFuelRpc("fuel_delete_transfer", { p_actor: actor, p_id: id });
    expect(await balance(from)).toMatchObject({ balance: 100, out: 0 });
    expect(await balance(to)).toMatchObject({ balance: 0, in: 0 });

    // destination has issued the transferred fuel already: deleting would push it below zero
    const id2 = await saveTransfer({ actor, from, to, litres: 60 });
    const vehicle = await seedVehicle();
    const employee = await seedPerson();
    await callFuelRpc("fuel_save_issue", {
      p_actor: actor, p_id: null, p_depot_id: to, p_vehicle_id: vehicle, p_employee_id: employee,
      p_issued_at: "2026-09-21T03:00:00.000Z", p_litres: 50, p_odometer: 1, p_photo_path: null, p_note: null,
    });
    await expect(callFuelRpc("fuel_delete_transfer", { p_actor: actor, p_id: id2 })).rejects.toMatchObject({
      code: "FUEL_INSUFFICIENT",
    });
    expect((await balance(from)).balance).toBe(40);
    void type;
    await expect(callFuelRpc("fuel_delete_transfer", { p_actor: actor, p_id: crypto.randomUUID() })).rejects.toMatchObject({
      code: "FUEL_NOT_FOUND",
    });
  });

  it("shows both legs in the ledger with the right running balance", async () => {
    const { actor, from, to } = await pair({ from: 500, to: 50 });
    const id = await saveTransfer({ actor, from, to, litres: 120, at: "2026-09-20T03:00:00.000Z" });
    const range = { p_from: "2026-09-01T00:00:00Z", p_to: "2026-10-01T00:00:00Z", p_limit: 100 };
    const outRows = await callFuelRpc<Array<Record<string, unknown>>>("fuel_ledger", { p_depot_id: from, ...range });
    const inRows = await callFuelRpc<Array<Record<string, unknown>>>("fuel_ledger", { p_depot_id: to, ...range });
    expect(outRows).toHaveLength(1);
    expect(outRows[0]).toMatchObject({ kind: "transfer_out", id, delta_litres: -120, running_balance: 380 });
    expect(inRows[0]).toMatchObject({ kind: "transfer_in", id, delta_litres: 120, running_balance: 170 });
    const toName = (await serviceRole().from("fuel_depots").select("name").eq("id", to).single()).data!.name;
    const fromName = (await serviceRole().from("fuel_depots").select("name").eq("id", from).single()).data!.name;
    expect(outRows[0].label).toBe(toName);
    expect(inRows[0].label).toBe(fromName);
    expect(outRows[0].recorded_via).toBe("admin");
  });

  it("names the app person as the recorder", async () => {
    const { actor, from, to } = await pair();
    const person = await seedPerson();
    await saveTransfer({ actor: null, from, to, litres: 10, via: "app", person, meterBefore: 1, meterAfter: 11, photo: "app/x.jpg", extra: ["app/y.jpg"] });
    const rows = await callFuelRpc<Array<Record<string, unknown>>>("fuel_ledger", {
      p_depot_id: to, p_from: "2026-09-01T00:00:00Z", p_to: "2026-10-01T00:00:00Z", p_limit: 10,
    });
    expect(rows[0]).toMatchObject({ recorded_via: "app", file_count: 2, has_file: true, meter_before: 1, meter_after: 11 });
    expect(String(rows[0].recorded_by)).toMatch(/\(แอป\)$/);
  });

  it("adds transferred litres to the monthly summary and closing balance", async () => {
    const { actor, from, to } = await pair({ from: 500, to: 0 });
    await saveTransfer({ actor, from, to, litres: 100, at: "2026-09-10T03:00:00.000Z" });
    await saveTransfer({ actor, from, to, litres: 30, at: "2026-10-05T03:00:00.000Z" });
    const sept = await callFuelRpc<Array<Record<string, unknown>>>("fuel_monthly_summary", { p_month: "2026-09-01" });
    const oct = await callFuelRpc<Array<Record<string, unknown>>>("fuel_monthly_summary", { p_month: "2026-10-01" });
    const pick = (rows: Array<Record<string, unknown>>, id: string) => rows.find((r) => r.depot_id === id)!;
    expect(pick(sept, from)).toMatchObject({ transferred_in_litres: 0, transferred_out_litres: 100, closing_balance: 400 });
    expect(pick(sept, to)).toMatchObject({ transferred_in_litres: 100, transferred_out_litres: 0, closing_balance: 100 });
    expect(pick(oct, to)).toMatchObject({ transferred_in_litres: 30, closing_balance: 130 });
  });

  it("blocks deleting a depot with transfers and locks its fuel type", async () => {
    const { actor, from, to } = await pair({ from: 100 });
    await saveTransfer({ actor, from, to, litres: 10 });
    await expect(callFuelRpc("fuel_delete_depot", { p_actor: actor, p_id: to })).rejects.toMatchObject({
      code: "FUEL_DEPOT_HAS_RECORDS",
    });
    const newType = await seedFuelType();
    await expect(
      callFuelRpc("fuel_save_depot", {
        p_actor: actor, p_id: to, p_name: unique("คลัง"), p_fuel_type_id: newType, p_capacity: 1000,
        p_low_stock: 0, p_opening: 0, p_is_active: true,
      })
    ).rejects.toMatchObject({ code: "FUEL_TYPE_LOCKED" });
  });

  it("links a depot to an active vehicle, one depot per vehicle", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const vehicle = await seedVehicle();
    const a = await depot(actor, type, { vehicleId: vehicle });
    expect((await serviceRole().from("fuel_depots").select("vehicle_id").eq("id", a).single()).data?.vehicle_id).toBe(vehicle);
    await expect(depot(actor, type, { vehicleId: vehicle })).rejects.toMatchObject({ code: "FUEL_VEHICLE_ALREADY_LINKED" });
    await expect(depot(actor, type, { vehicleId: await seedVehicle(false) })).rejects.toMatchObject({
      code: "FUEL_VEHICLE_INACTIVE",
    });
    // the same depot may be saved again with the same vehicle, and unlinked
    await callFuelRpc("fuel_save_depot", {
      p_actor: actor, p_id: a, p_name: unique("คลัง"), p_fuel_type_id: type, p_capacity: 1000,
      p_low_stock: 0, p_opening: 0, p_is_active: true, p_vehicle_id: vehicle,
    });
    // concurrent links of one vehicle: exactly one wins
    const v2 = await seedVehicle();
    const settled = await Promise.allSettled([depot(actor, type, { vehicleId: v2 }), depot(actor, type, { vehicleId: v2 })]);
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((settled.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.code).toBe("FUEL_VEHICLE_ALREADY_LINKED");
  });

  it("keeps the old eight-argument save_depot call working (no vehicle)", async () => {
    const actor = await actorId();
    const id = await callFuelRpc<string>("fuel_save_depot", {
      p_actor: actor, p_id: null, p_name: unique("คลัง"), p_fuel_type_id: await seedFuelType(), p_capacity: 10,
      p_low_stock: 0, p_opening: 0, p_is_active: true,
    });
    expect((await serviceRole().from("fuel_depots").select("vehicle_id").eq("id", id).single()).data?.vehicle_id).toBeNull();
  });

  it("blocks retiring a vehicle that backs an active depot until it is unlinked", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const vehicle = await seedVehicle();
    const id = await depot(actor, type, { vehicleId: vehicle });
    const retire = () => serviceRole().from("vehicles").update({ is_active: false }).eq("id", vehicle);
    expect((await retire()).error?.message).toContain("unlinked from its fuel depot");
    await callFuelRpc("fuel_save_depot", {
      p_actor: actor, p_id: id, p_name: unique("คลัง"), p_fuel_type_id: type, p_capacity: 1000,
      p_low_stock: 0, p_opening: 0, p_is_active: true, p_vehicle_id: null,
    });
    expect((await retire()).error).toBeNull();
  });

  it("audits transfers with the actor and the app person", async () => {
    const { actor, from, to } = await pair();
    const person = await seedPerson();
    const id = await saveTransfer({ actor, from, to, litres: 10, via: "app", person });
    await callFuelRpc("fuel_delete_transfer", { p_actor: actor, p_id: id });
    const { data } = await serviceRole().from("fuel_audit_log").select("*").eq("table_name", "fuel_transfers").eq("row_id", id).order("id");
    expect(data?.map((r) => r.action)).toEqual(["insert", "delete"]);
    expect(data?.[0]).toMatchObject({ changed_by: actor, changed_by_person: person });
    expect(data?.[1].changed_by_person).toBeNull();
  });
});
