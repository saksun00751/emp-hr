// tests/integration/supply-inventory.test.ts
import { describe, expect, it } from "vitest";
import { PermissionDeniedError } from "@/lib/permissions";
import {
  adjustStock,
  createItem,
  createLookup,
  deleteItem,
  deleteLookup,
  listItems,
  listLookup,
  listMovements,
  receiveStock,
  setItemActive,
  setLookupActive,
} from "@/lib/supply-catalog";
import { SupplyError } from "@/lib/supply-errors";
import { adminClient, ownerClient, seedItem, stockOf, unique } from "./supply-helpers";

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

