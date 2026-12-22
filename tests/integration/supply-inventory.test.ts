// tests/integration/supply-inventory.test.ts
import { describe, expect, it } from "vitest";
import { PermissionDeniedError } from "@/lib/permissions";
import {
  adjustStock,
  createItem,
  createLookup,
  deleteItem,
  createItemWithOpening,
  deleteLookup,
  getSupplySummary,
  listItems,
  listLookup,
  listMovements,
  receiveStock,
  setItemActive,
  setItemPhoto,
  setLookupActive,
  updateItem,
} from "@/lib/supply-catalog";
import { getSupplyCatalog } from "@/lib/supplies-app";
import { adminIssueSupply, decideSupply, listAllSupplies } from "@/lib/supplies";
import { cancelMySupply, listMySupplies, submitSupply } from "@/lib/supplies-app";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { SupplyError } from "@/lib/supply-errors";
import { adminClient, ownerClient, seedItem, seedPerson, stockOf, unique } from "./supply-helpers";

describe("supply stock ledger", () => {
  it("balance equals receipts minus issues plus adjustments", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem();
    await receiveStock(owner, itemId, 10, "รับของ");
    await adjustStock(owner, itemId, -3, "นับสต็อกแล้วขาด");
    await adjustStock(owner, itemId, 2, "พบเพิ่ม");
    expect(await stockOf(itemId)).toBe(9);
    const movements = await listMovements(owner, itemId);
    expect(movements.map((m) => [m.kind, m.qty])).toEqual([["adjustment", 2], ["adjustment", -3], ["receipt", 10]]);
  });

  it("refuses an adjustment that would take stock below zero", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem({ stock: 2 });
    await expect(adjustStock(owner, itemId, -5, "ตัดของเสีย")).rejects.toMatchObject({ code: "insufficient_stock" });
    expect(await stockOf(itemId)).toBe(2);
  });

  it("requires a note for adjustments and a positive quantity for receipts", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem({ stock: 1 });
    await expect(adjustStock(owner, itemId, 1, "  ")).rejects.toBeInstanceOf(SupplyError);
    await expect(receiveStock(owner, itemId, 0, null)).rejects.toThrow();
    await expect(receiveStock(owner, itemId, 1.5, null)).rejects.toThrow();
  });

  it("enforces the supplies permission per action", async () => {
    const { itemId } = await seedItem({ stock: 1 });
    const none = await adminClient([]);
    const readOnly = await adminClient(["read"]);
    const creator = await adminClient(["read", "create"]);
    await expect(receiveStock(none, itemId, 1, null)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(receiveStock(readOnly, itemId, 1, null)).rejects.toBeInstanceOf(PermissionDeniedError);
    await receiveStock(creator, itemId, 1, null);
    await expect(adjustStock(creator, itemId, -1, "x")).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await stockOf(itemId)).toBe(2);
  });
});

describe("supply catalog", () => {
  it("creates, lists and deactivates items with their balance", async () => {
    const owner = await ownerClient();
    const category = await createLookup(owner, "supply_categories", unique("เครื่องเขียน"));
    const unit = await createLookup(owner, "supply_units", unique("รีม"));
    const item = await createItem(owner, { name: unique("กระดาษ"), categoryId: category.id, unitId: unit.id, lowStockThreshold: 5 });
    await receiveStock(owner, item.id, 4, null);

    const listed = (await listItems(owner)).find((i) => i.id === item.id);
    expect(listed).toMatchObject({ balance: 4, lowStockThreshold: 5, isLow: true, isActive: true, unitName: unit.name, categoryName: category.name });

    await setItemActive(owner, item.id, false);
    expect((await listItems(owner)).find((i) => i.id === item.id)?.isActive).toBe(false);
  });

  it("rejects duplicate names and inactive category/unit on new items", async () => {
    const owner = await ownerClient();
    const name = unique("หมวดซ้ำ");
    const category = await createLookup(owner, "supply_categories", name);
    await expect(createLookup(owner, "supply_categories", name.toUpperCase())).rejects.toThrow("มี");
    const unit = await createLookup(owner, "supply_units", unique("ชิ้น"));
    await setLookupActive(owner, "supply_categories", category.id, false);
    await expect(createItem(owner, { name: unique("x"), categoryId: category.id, unitId: unit.id, lowStockThreshold: 0 })).rejects.toThrow();
  });

  it("lets an item keep a category or unit that was deactivated later, but not move to one", async () => {
    const owner = await ownerClient();
    const { itemId, categoryId, unitId } = await seedItem();
    await setLookupActive(owner, "supply_categories", categoryId, false);
    await updateItem(owner, itemId, { name: unique("เปลี่ยนชื่อ"), categoryId, unitId, lowStockThreshold: 3 });
    expect((await listItems(owner)).find((i) => i.id === itemId)?.lowStockThreshold).toBe(3);
    const other = await createLookup(owner, "supply_categories", unique("ใหม่"));
    await setLookupActive(owner, "supply_categories", other.id, false);
    await expect(updateItem(owner, itemId, { name: unique("x"), categoryId: other.id, unitId, lowStockThreshold: 3 })).rejects.toThrow("ปิดใช้งาน");
  });

  it("refuses to delete lookups and items that are in use", async () => {
    const owner = await ownerClient();
    const { itemId, categoryId } = await seedItem({ stock: 1 });
    await expect(deleteLookup(owner, "supply_categories", categoryId)).rejects.toThrow("ปิดใช้งาน");
    await expect(deleteItem(owner, itemId)).rejects.toThrow("ปิดใช้งาน");
    const fresh = await seedItem();
    await deleteItem(owner, fresh.itemId);
    expect((await listItems(owner)).some((i) => i.id === fresh.itemId)).toBe(false);
    expect((await listLookup(owner, "supply_categories")).some((c) => c.id === categoryId)).toBe(true);
  });
});


const one = (itemId: string, qty: number) => [{ item_id: itemId, qty }];
const submit = (personId: string, lines: unknown, extra: Partial<{ reason: string; clientRequestId: string | null }> = {}) =>
  submitSupply(personId, { lines, reason: extra.reason ?? "ใช้ในแผนก", clientRequestId: extra.clientRequestId ?? null });

describe("supply requests", () => {
  it("submitting reserves nothing; approving deducts stock", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 10 });
    const request = await submit(personId, one(itemId, 4));
    expect(request.status).toBe("pending");
    expect(await stockOf(itemId)).toBe(10);

    await decideSupply(owner, request.id, "approved", null);
    expect(await stockOf(itemId)).toBe(6);
    const [mine] = await listMySupplies(personId);
    expect(mine).toMatchObject({ status: "approved", lines: [{ qtyRequested: 4, qtyApproved: 4 }] });
  });

  it("blocks approval when stock ran out, leaving the request pending", async () => {
    const owner = await ownerClient();
    const a = await seedPerson();
    const b = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const first = await submit(a.personId, one(itemId, 4));
    const second = await submit(b.personId, one(itemId, 4));
    await decideSupply(owner, first.id, "approved", null);
    await expect(decideSupply(owner, second.id, "approved", null)).rejects.toMatchObject({ code: "insufficient_stock" });
    expect(await stockOf(itemId)).toBe(1);
    expect((await listMySupplies(b.personId))[0].status).toBe("pending");
  });

  it("never oversells when two approvals race", async () => {
    const owner = await ownerClient();
    const a = await seedPerson();
    const b = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const first = await submit(a.personId, one(itemId, 4));
    const second = await submit(b.personId, one(itemId, 4));
    const results = await Promise.allSettled([
      decideSupply(owner, first.id, "approved", null),
      decideSupply(owner, second.id, "approved", null),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(itemId)).toBe(1);
  });

  it("allows approving fewer than requested but never more", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 10 });
    const tooMany = await submit(personId, one(itemId, 4));
    await expect(decideSupply(owner, tooMany.id, "approved", null, [{ itemId, qty: 5 }])).rejects.toMatchObject({ code: "invalid_request" });
    expect(await stockOf(itemId)).toBe(10);
    await decideSupply(owner, tooMany.id, "approved", null, [{ itemId, qty: 2 }]);
    expect(await stockOf(itemId)).toBe(8);
    expect((await listMySupplies(personId))[0].lines[0]).toMatchObject({ qtyRequested: 4, qtyApproved: 2 });
  });

  it("rejecting needs a note and leaves stock alone", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 3 });
    const request = await submit(personId, one(itemId, 1));
    await expect(decideSupply(owner, request.id, "rejected", "  ")).rejects.toThrow();
    await decideSupply(owner, request.id, "rejected", "ไม่จำเป็น");
    expect(await stockOf(itemId)).toBe(3);
    expect((await listMySupplies(personId))[0]).toMatchObject({ status: "rejected", decisionNote: "ไม่จำเป็น" });
  });

  it("validates submissions", async () => {
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 2 });
    const inactive = await seedItem({ stock: 5, active: false });
    await expect(submit(personId, one(itemId, 3))).rejects.toMatchObject({ code: "insufficient_stock" });
    await expect(submit(personId, one(inactive.itemId, 1))).rejects.toMatchObject({ code: "item_unavailable" });
    await expect(submit(personId, [...one(itemId, 1), ...one(itemId, 1)])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(submit(personId, one(itemId, 0))).rejects.toMatchObject({ code: "invalid_request" });
    await expect(submit(personId, one(itemId, 1), { reason: " " })).rejects.toMatchObject({ code: "invalid_request" });
    expect(await listMySupplies(personId)).toHaveLength(0);
  });

  it("returns the original request when the client request id repeats", async () => {
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const clientRequestId = crypto.randomUUID();
    const first = await submit(personId, one(itemId, 1), { clientRequestId });
    const again = await submit(personId, one(itemId, 1), { clientRequestId });
    expect(again.id).toBe(first.id);
    expect(await listMySupplies(personId)).toHaveLength(1);
  });

  it("lets only the owner cancel, and only while pending", async () => {
    const owner = await ownerClient();
    const mine = await seedPerson();
    const other = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const request = await submit(mine.personId, one(itemId, 1));
    await expect(cancelMySupply(other.personId, request.id)).rejects.toMatchObject({ code: "not_found" });
    expect((await cancelMySupply(mine.personId, request.id)).status).toBe("cancelled");
    await expect(cancelMySupply(mine.personId, request.id)).rejects.toMatchObject({ code: "not_pending" });
    await expect(decideSupply(owner, request.id, "approved", null)).rejects.toMatchObject({ code: "not_pending" });
  });

  it("denies deciding without the supplies update grant", async () => {
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const request = await submit(personId, one(itemId, 1));
    const readOnly = await adminClient(["read"]);
    await expect(decideSupply(readOnly, request.id, "approved", null)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await stockOf(itemId)).toBe(5);
  });

  it("refuses to mark a catalog request approved behind the decide function's back", async () => {
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const request = await submit(personId, one(itemId, 1));
    const { error } = await createServiceRoleSupabaseClient().from("supply_requests").update({ status: "approved" }).eq("id", request.id);
    expect(error?.message).toContain("SUPPLY_USE_DECIDE_FUNCTION");
    expect(await stockOf(itemId)).toBe(5);
    expect((await listMySupplies(personId))[0].status).toBe("pending");
  });

  it("approves a legacy free-text request without moving stock", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 5 });
    const db = createServiceRoleSupabaseClient();
    const { data, error } = await db
      .from("supply_requests")
      .insert({ person_id: personId, items: [{ name: "ปากกา", quantity: 2, unit: "ด้าม" }], reason: "เดิม" })
      .select("id")
      .single();
    if (error || !data) throw error;
    await decideSupply(owner, data.id, "approved", null);
    expect(await stockOf(itemId)).toBe(5);
    const listed = (await listAllSupplies(owner, "approved")).find((r) => r.id === data.id);
    expect(listed).toMatchObject({ status: "approved", lines: [], items: [{ name: "ปากกา", quantity: 2, unit: "ด้าม" }] });
  });
});

describe("admin issue", () => {
  it("creates an approved request, deducts at once and queues no Telegram approval", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 6 });
    const id = await adminIssueSupply(owner, personId, [{ itemId, qty: 2 }], "ให้ใช้งานด่วน");
    expect(await stockOf(itemId)).toBe(4);
    const listed = (await listAllSupplies(owner, "approved")).find((r) => r.id === id);
    expect(listed).toMatchObject({ recordedVia: "admin", status: "approved", lines: [{ qtyRequested: 2, qtyApproved: 2 }] });
    const { count } = await createServiceRoleSupabaseClient()
      .from("telegram_approval_outbox")
      .select("id", { count: "exact", head: true })
      .eq("request_kind", "supply")
      .eq("request_id", id);
    expect(count).toBe(0);
  });

  it("creates nothing when stock is short, and needs the update grant", async () => {
    const owner = await ownerClient();
    const { personId } = await seedPerson();
    const { itemId } = await seedItem({ stock: 1 });
    await expect(adminIssueSupply(owner, personId, [{ itemId, qty: 3 }], "x")).rejects.toMatchObject({ code: "insufficient_stock" });
    expect(await stockOf(itemId)).toBe(1);
    expect(await listMySupplies(personId)).toHaveLength(0);
    const createOnly = await adminClient(["read", "create"]);
    await expect(adminIssueSupply(createOnly, personId, [{ itemId, qty: 1 }], "x")).rejects.toBeInstanceOf(PermissionDeniedError);
    const updater = await adminClient(["read", "update"]);
    await adminIssueSupply(updater, personId, [{ itemId, qty: 1 }], "x");
    expect(await stockOf(itemId)).toBe(0);
  });
});

describe("supply menu redesign services", () => {
  it("creates category, unit, item and an opening receipt in one step", async () => {
    const owner = await ownerClient();
    const categoryName = unique("เครื่องเขียน");
    const unitName = unique("กล่อง");
    const id = await createItemWithOpening(owner, { name: unique("ปากกา"), newCategoryName: categoryName, newUnitName: unitName, lowStockThreshold: 2, openingQty: 10 });
    const item = (await listItems(owner)).find((i) => i.id === id);
    expect(item).toMatchObject({ balance: 10, categoryName, unitName, lowStockThreshold: 2, status: "ok", hasHistory: true });
    const movements = await listMovements(owner, id);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ kind: "receipt", qty: 10, note: "ยอดตั้งต้น" });
  });

  it("writes no movement for a zero opening quantity and reuses a category by name, ignoring case", async () => {
    const owner = await ownerClient();
    const existing = await createLookup(owner, "supply_categories", unique("หมวดซ้ำ-abc"));
    const unit = await createLookup(owner, "supply_units", unique("หน่วย"));
    const id = await createItemWithOpening(owner, { name: unique("ของ"), newCategoryName: existing.name.toUpperCase(), unitId: unit.id, lowStockThreshold: "", openingQty: "" });
    const item = (await listItems(owner)).find((i) => i.id === id);
    expect(item).toMatchObject({ categoryId: existing.id, balance: 0, hasHistory: false, status: "out" });
    expect(await listMovements(owner, id)).toHaveLength(0);
  });

  it("refuses an inactive category and leaves nothing behind on a duplicate item name", async () => {
    const owner = await ownerClient();
    const inactive = await createLookup(owner, "supply_categories", unique("ปิดอยู่"));
    await setLookupActive(owner, "supply_categories", inactive.id, false);
    await expect(createItemWithOpening(owner, { name: unique("x"), newCategoryName: inactive.name, newUnitName: unique("u"), lowStockThreshold: 0, openingQty: 0 })).rejects.toThrow("ปิดใช้งาน");

    const name = unique("ซ้ำ");
    const unit = await createLookup(owner, "supply_units", unique("หน่วย"));
    await createItemWithOpening(owner, { name, newCategoryName: unique("หมวด"), unitId: unit.id, lowStockThreshold: 0, openingQty: 0 });
    const orphan = unique("หมวดกำพร้า");
    await expect(createItemWithOpening(owner, { name, newCategoryName: orphan, unitId: unit.id, lowStockThreshold: 0, openingQty: 0 })).rejects.toThrow("มีของชื่อนี้อยู่แล้ว");
    expect((await listLookup(owner, "supply_categories")).some((c) => c.name === orphan)).toBe(false);
  });

  it("requires exactly one of id or name, and the create grant", async () => {
    const owner = await ownerClient();
    const { categoryId, unitId } = await seedItem();
    await expect(createItemWithOpening(owner, { name: unique("x"), categoryId, newCategoryName: "ใหม่", unitId, lowStockThreshold: 0, openingQty: 0 })).rejects.toBeInstanceOf(SupplyError);
    await expect(createItemWithOpening(owner, { name: unique("x"), unitId, lowStockThreshold: 0, openingQty: 0 })).rejects.toBeInstanceOf(SupplyError);
    const updateOnly = await adminClient(["read", "update"]);
    await expect(createItemWithOpening(updateOnly, { name: unique("x"), categoryId, unitId, lowStockThreshold: 0, openingQty: 0 })).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("classifies items, filters by status and summarises low/out among active items", async () => {
    const owner = await ownerClient();
    const out = await seedItem({ stock: 0, threshold: 0 });
    const low = await seedItem({ stock: 2, threshold: 5 });
    const ok = await seedItem({ stock: 9, threshold: 5 });
    const inactiveOut = await seedItem({ stock: 0, active: false });
    const all = await listItems(owner);
    const statusOf = (id: string) => all.find((i) => i.id === id)?.status;
    expect([statusOf(out.itemId), statusOf(low.itemId), statusOf(ok.itemId)]).toEqual(["out", "low", "ok"]);
    expect(all.find((i) => i.id === low.itemId)?.hasHistory).toBe(true);
    expect(all.find((i) => i.id === out.itemId)?.hasHistory).toBe(false);

    const lows = (await listItems(owner, { filter: "low" })).map((i) => i.id);
    expect(lows).toContain(low.itemId);
    expect(lows).not.toContain(ok.itemId);
    expect(lows).not.toContain(out.itemId);
    const outs = (await listItems(owner, { filter: "out" })).map((i) => i.id);
    expect(outs).toContain(out.itemId);
    expect(outs).not.toContain(inactiveOut.itemId);

    const summary = await getSupplySummary(owner);
    expect(summary.low).toBeGreaterThanOrEqual(1);
    expect(summary.out).toBeGreaterThanOrEqual(1);
    expect(summary.pending).toBeGreaterThanOrEqual(0);
  });
});

describe("supply item photos", () => {
  const png = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "a.png", { type: "image/png" });
  const photoOf = async (itemId: string) => (await listItems(await ownerClient())).find((i) => i.id === itemId)?.photoUrl ?? null;

  it("attaches, replaces and removes a photo, serving it by signed URL in admin and Employee App catalogs", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem({ stock: 3 });
    expect(await photoOf(itemId)).toBeNull();

    await setItemPhoto(owner, itemId, png());
    const first = await photoOf(itemId);
    expect(first).toMatch(/^https?:\/\/.+supply-photos/);
    expect((await fetch(first!)).status).toBe(200);

    const catalogItem = (await getSupplyCatalog()).flatMap((c) => c.items).find((i) => i.id === itemId);
    expect(catalogItem?.photoUrl).toBeTruthy();

    await setItemPhoto(owner, itemId, png());
    const second = await photoOf(itemId);
    expect(second).not.toBe(first);

    await setItemPhoto(owner, itemId, null);
    expect(await photoOf(itemId)).toBeNull();
  });

  it("rejects non-images and files over 5 MB without touching the item", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem();
    await expect(setItemPhoto(owner, itemId, new File(["x"], "a.pdf", { type: "application/pdf" }))).rejects.toThrow("JPG, PNG");
    await expect(setItemPhoto(owner, itemId, new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }))).rejects.toThrow("5 MB");
    await expect(setItemPhoto(owner, itemId, new File([], "empty.png", { type: "image/png" }))).rejects.toThrow("5 MB");
    expect(await photoOf(itemId)).toBeNull();
  });

  it("lets create add a first photo but needs update to change it", async () => {
    const owner = await ownerClient();
    const { itemId } = await seedItem();
    const creator = await adminClient(["read", "create"]);
    await setItemPhoto(creator, itemId, png(), "create");
    await expect(setItemPhoto(creator, itemId, png(), "create")).rejects.toThrow("มีรูปอยู่แล้ว");
    await expect(setItemPhoto(creator, itemId, null)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await photoOf(itemId)).toBeTruthy();
    await setItemPhoto(owner, itemId, null);
  });
});
