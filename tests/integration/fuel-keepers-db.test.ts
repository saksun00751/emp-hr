import { describe, expect, it } from "vitest";
import { callFuelRpc, serviceRole } from "@/lib/fuel/access";
import { ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

/** SQL-level tests for depot keepers (fuel_save_depot) and app receipts (fuel_save_receipt, fuel_ledger). */

async function actorId() {
  return (await ownerSession()).id;
}

function saveDepot(
  actor: string,
  fuelTypeId: string,
  opts: { id?: string | null; keepers?: string[] | null; opening?: number; capacity?: number; active?: boolean } = {}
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
    p_keeper_ids: opts.keepers ?? null,
  });
}

async function keepersOf(depotId: string) {
  const { data } = await serviceRole().from("fuel_depots").select("keeper_person_ids").eq("id", depotId).single();
  return (data?.keeper_person_ids ?? []) as string[];
}

describe("depot keepers (database)", () => {
  it("sets, replaces, clears and leaves keepers unchanged when null", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const [a, b] = [await seedPerson(), await seedPerson()];

    const id = await saveDepot(actor, type, { keepers: [a, b, a] });
    expect((await keepersOf(id)).sort()).toEqual([a, b].sort()); // de-duplicated

    await saveDepot(actor, type, { id, keepers: null });
    expect((await keepersOf(id)).sort()).toEqual([a, b].sort());

    await saveDepot(actor, type, { id, keepers: [b] });
    expect(await keepersOf(id)).toEqual([b]);

    await saveDepot(actor, type, { id, keepers: [] });
    expect(await keepersOf(id)).toEqual([]);

    expect(await keepersOf(await saveDepot(actor, type))).toEqual([]); // none by default
  });

  it("rejects an unknown or anonymized person and changes nothing", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const keeper = await seedPerson();
    const id = await saveDepot(actor, type, { keepers: [keeper] });

    await expect(saveDepot(actor, type, { id, keepers: [crypto.randomUUID()] })).rejects.toMatchObject({ code: "FUEL_KEEPER_INVALID" });
    await expect(saveDepot(actor, type, { keepers: [keeper, crypto.randomUUID()] })).rejects.toMatchObject({ code: "FUEL_KEEPER_INVALID" });

    const gone = await seedPerson();
    await serviceRole().from("people").update({ anonymized_at: new Date().toISOString() }).eq("id", gone);
    await expect(saveDepot(actor, type, { id, keepers: [keeper, gone] })).rejects.toMatchObject({ code: "FUEL_KEEPER_INVALID" });
    expect(await keepersOf(id)).toEqual([keeper]);
  });

  it("audits the keeper change", async () => {
    const actor = await actorId();
    const type = await seedFuelType();
    const [a, b] = [await seedPerson(), await seedPerson()];
    const id = await saveDepot(actor, type, { keepers: [a] });
    await saveDepot(actor, type, { id, keepers: [b] });
    const { data } = await serviceRole().from("fuel_audit_log").select("*").eq("table_name", "fuel_depots").eq("row_id", id).order("id");
    expect(data?.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(data?.[1].old_data.keeper_person_ids).toEqual([a]);
    expect(data?.[1].new_data.keeper_person_ids).toEqual([b]);
  });

  // Backfill (verified manually against the migration, not testable through PostgREST):
  //   update fuel_depots d set keeper_person_ids = array[v.assigned_employee_id]
  //   from vehicles v where d.vehicle_id = v.id and v.assigned_employee_id is not null;
  // Depots whose vehicle had no assignee keep the default empty array.
});

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------
interface ReceiptArgs {
  actor?: string | null;
  depot: string;
  id?: string | null;
  litres?: number;
  price?: number;
  photo?: string | null;
  extra?: string[];
  via?: "admin" | "app";
  person?: string | null;
  requestId?: string | null;
  at?: string;
}

function saveReceipt(a: ReceiptArgs) {
  return callFuelRpc<string>("fuel_save_receipt", {
    p_actor: a.actor ?? null,
    p_id: a.id ?? null,
    p_depot_id: a.depot,
    p_received_at: a.at ?? "2026-09-20T03:00:00.000Z",
    p_litres: a.litres ?? 100,
    p_unit_price: a.price ?? 30,
    p_supplier_name: "ปตท.",
    p_document_no: "INV-1",
    p_attachment_path: a.photo === undefined ? "app/x/a.jpg" : a.photo,
    p_note: null,
    p_extra_attachment_paths: a.extra ?? [],
    p_via: a.via ?? "admin",
    p_person_actor: a.person ?? null,
    p_client_request_id: a.requestId ?? null,
  });
}

async function receiptDepot(opts: { opening?: number; capacity?: number } = {}) {
  const actor = await actorId();
  const depot = await saveDepot(actor, await seedFuelType(), { opening: opts.opening ?? 0, capacity: opts.capacity ?? 1000 });
  return { actor, depot };
}

async function receiptRow(id: string) {
  const { data } = await serviceRole().from("fuel_receipts").select("*").eq("id", id).single();
  return data!;
}

async function receiptCount(depot: string) {
  const { count } = await serviceRole().from("fuel_receipts").select("id", { count: "exact", head: true }).eq("depot_id", depot);
  return count;
}

describe("app receipts (database)", () => {
  it("stores via, person, extra documents and the client request id", async () => {
    const { depot } = await receiptDepot();
    const person = await seedPerson();
    const requestId = crypto.randomUUID();
    const id = await saveReceipt({ depot, via: "app", person, requestId, extra: ["app/x/b.jpg", "app/x/c.jpg"] });
    expect(await receiptRow(id)).toMatchObject({
      recorded_via: "app",
      created_by_person: person,
      client_request_id: requestId,
      extra_attachment_paths: ["app/x/b.jpg", "app/x/c.jpg"],
      attachment_path: "app/x/a.jpg",
      created_by: null,
    });
    const { data } = await serviceRole().from("fuel_audit_log").select("changed_by_person").eq("table_name", "fuel_receipts").eq("row_id", id);
    expect(data?.[0].changed_by_person).toBe(person);
  });

  it("keeps the old ten-argument admin call working", async () => {
    const { actor, depot } = await receiptDepot();
    const { data, error } = await serviceRole().rpc("fuel_save_receipt", {
      p_actor: actor, p_id: null, p_depot_id: depot, p_received_at: "2026-09-20T03:00:00.000Z", p_litres: 10,
      p_unit_price: 1, p_supplier_name: null, p_document_no: null, p_attachment_path: null, p_note: null,
    });
    expect(error).toBeNull();
    expect(await receiptRow(data as string)).toMatchObject({ recorded_via: "admin", extra_attachment_paths: [], client_request_id: null });
  });

  it("is idempotent on client_request_id: a retry returns the same row and no second movement", async () => {
    const { depot } = await receiptDepot();
    const person = await seedPerson();
    const requestId = crypto.randomUUID();
    const first = await saveReceipt({ depot, via: "app", person, requestId, litres: 40 });
    const again = await saveReceipt({ depot, via: "app", person, requestId, litres: 40 });
    expect(again).toBe(first);
    expect(await receiptCount(depot)).toBe(1);
  });

  it("a concurrent race on one client_request_id creates one row", async () => {
    const { depot } = await receiptDepot();
    const person = await seedPerson();
    const requestId = crypto.randomUUID();
    const ids = await Promise.all(
      Array.from({ length: 4 }, () => saveReceipt({ depot, via: "app", person, requestId, litres: 25 }))
    );
    expect(new Set(ids).size).toBe(1);
    expect(await receiptCount(depot)).toBe(1);
    const { data } = await serviceRole().from("fuel_depot_balances").select("received_litres").eq("depot_id", depot).single();
    expect(Number(data?.received_litres)).toBe(25);
  });

  it("an admin edit keeps the app fields", async () => {
    const { actor, depot } = await receiptDepot();
    const person = await seedPerson();
    const requestId = crypto.randomUUID();
    const id = await saveReceipt({ depot, via: "app", person, requestId, extra: ["app/x/b.jpg"] });
    await saveReceipt({ actor, id, depot, litres: 60, price: 31, photo: "app/x/a.jpg" });
    expect(await receiptRow(id)).toMatchObject({
      litres: 60,
      recorded_via: "app",
      created_by_person: person,
      client_request_id: requestId,
      extra_attachment_paths: ["app/x/b.jpg"],
      updated_by: actor,
    });
  });

  it("rejects a receipt over capacity and leaves nothing behind", async () => {
    const { depot } = await receiptDepot({ opening: 900, capacity: 1000 });
    await expect(saveReceipt({ depot, via: "app", person: await seedPerson(), requestId: crypto.randomUUID(), litres: 200 })).rejects.toMatchObject({
      code: "FUEL_OVER_CAPACITY",
    });
    expect(await receiptCount(depot)).toBe(0);
  });

  it("rejects more than two extra documents", async () => {
    const { depot } = await receiptDepot();
    await expect(saveReceipt({ depot, extra: ["a", "b", "c"] })).rejects.toMatchObject({ code: "23514" });
  });

  it("shows the app recorder, real source and file count with extras in the ledger", async () => {
    const { actor, depot } = await receiptDepot();
    const person = await seedPerson();
    const { data: p } = await serviceRole().from("people").select("first_name, last_name").eq("id", person).single();
    const appId = await saveReceipt({ depot, via: "app", person, requestId: crypto.randomUUID(), extra: ["app/x/b.jpg", "app/x/c.jpg"], at: "2026-09-21T03:00:00.000Z" });
    const adminId = await saveReceipt({ actor, depot, photo: null, at: "2026-09-19T03:00:00.000Z" });
    const { data } = await serviceRole().rpc("fuel_ledger", {
      p_depot_id: depot, p_from: "2026-09-01T00:00:00.000Z", p_to: "2026-10-01T00:00:00.000Z", p_limit: 50,
    });
    const rows = data as Array<{ id: string; recorded_by: string; recorded_via: string; file_count: number; has_file: boolean }>;
    const app = rows.find((r) => r.id === appId)!;
    expect(app).toMatchObject({ recorded_via: "app", file_count: 3, has_file: true, recorded_by: `${p!.first_name} ${p!.last_name} (แอป)` });
    const admin = rows.find((r) => r.id === adminId)!;
    expect(admin).toMatchObject({ recorded_via: "admin", file_count: 0, has_file: false });
  });
});
