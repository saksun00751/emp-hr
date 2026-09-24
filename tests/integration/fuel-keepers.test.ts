import { describe, expect, it } from "vitest";
import { getDepot, listKeeperCandidates, saveDepot } from "@/lib/fuel/depots";
import { PermissionDeniedError } from "@/lib/permissions";
import { callFuelRpc, serviceRole } from "@/lib/fuel/access";
import { resolveFuelAttachmentPath } from "@/lib/fuel/attachment-path";
import { getReceipt, saveReceipt } from "@/lib/fuel/receipts";
import { adminSession, ownerSession, seedFuelType, seedPerson, unique } from "./fuel-helpers";

const depotInput = (fuelTypeId: string, overrides: Partial<Parameters<typeof saveDepot>[1]> = {}) => ({
  name: unique("คลัง"),
  fuelTypeId,
  capacityLitres: 1000,
  lowStockLitres: 0,
  openingBalanceLitres: 0,
  isActive: true,
  ...overrides,
});

describe("keeper candidates", () => {
  it("lists probation and active employees, not anonymized, terminated or non-employees", async () => {
    const { supabase } = await ownerSession();
    const admin = serviceRole();
    const mk = async (status: string | null, anonymized = false) => {
      const id = await seedPerson();
      if (anonymized) await admin.from("people").update({ anonymized_at: new Date().toISOString() }).eq("id", id);
      if (status) {
        const { error } = await admin
          .from("employments")
          .insert({ person_id: id, position: "ทดสอบ", start_date: "2026-01-01", status, employee_code: unique("KC") });
        if (error) throw error;
      }
      return id;
    };
    const active = await mk("active");
    const probation = await mk("probation");
    const terminated = await mk("terminated");
    const anonymized = await mk("active", true);
    const plain = await mk(null);
    try {
      const candidates = await listKeeperCandidates(supabase);
      const ids = candidates.map((c) => c.id);
      expect(ids).toContain(active);
      expect(ids).toContain(probation);
      for (const excluded of [terminated, anonymized, plain]) expect(ids).not.toContain(excluded);
      expect(candidates.find((c) => c.id === active)?.name).toContain("ทดสอบ");
    } finally {
      // Leave no active employees behind for suites that treat the roster as shared.
      await admin.from("employments").delete().in("person_id", [active, probation, terminated, anonymized]);
    }
  });

  it("needs fuel_stock:read", async () => {
    const { supabase } = await adminSession([["fuel_records", "read"]]);
    await expect(listKeeperCandidates(supabase)).rejects.toBeInstanceOf(PermissionDeniedError);
    const reader = await adminSession([["fuel_stock", "read"]]);
    await expect(listKeeperCandidates(reader.supabase)).resolves.toBeInstanceOf(Array);
  });
});

describe("setting keepers from the back office", () => {
  it("creates with keepers, replaces them, leaves them when omitted and clears with []", async () => {
    const { supabase } = await ownerSession();
    const type = await seedFuelType();
    const [a, b] = [await seedPerson(), await seedPerson()];
    const id = await saveDepot(supabase, depotInput(type, { keeperPersonIds: [a, b] }));
    expect((await getDepot(supabase, id))?.keeperPersonIds.sort()).toEqual([a, b].sort());

    await saveDepot(supabase, depotInput(type, { id, keeperPersonIds: [b] }));
    expect((await getDepot(supabase, id))?.keeperPersonIds).toEqual([b]);

    await saveDepot(supabase, depotInput(type, { id }));
    expect((await getDepot(supabase, id))?.keeperPersonIds).toEqual([b]);

    await saveDepot(supabase, depotInput(type, { id, keeperPersonIds: [] }));
    expect(await getDepot(supabase, id)).toMatchObject({ keeperPersonIds: [], keeperNames: [] });
  });

  it("rejects an invalid keeper with FUEL_KEEPER_INVALID", async () => {
    const { supabase } = await ownerSession();
    await expect(
      saveDepot(supabase, depotInput(await seedFuelType(), { keeperPersonIds: [crypto.randomUUID()] }))
    ).rejects.toMatchObject({ code: "FUEL_KEEPER_INVALID", message: expect.stringContaining("ผู้ดูแลคลัง") });
  });

  it("only fuel_stock create/update may set keepers", async () => {
    const type = await seedFuelType();
    const person = await seedPerson();
    const owner = await ownerSession();
    const id = await saveDepot(owner.supabase, depotInput(type));

    const recordsOnly = await adminSession([["fuel_records", "update"], ["fuel_records", "create"], ["fuel_stock", "read"]]);
    await expect(saveDepot(recordsOnly.supabase, depotInput(type, { id, keeperPersonIds: [person] }))).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(saveDepot(recordsOnly.supabase, depotInput(type, { keeperPersonIds: [person] }))).rejects.toBeInstanceOf(PermissionDeniedError);

    const updater = await adminSession([["fuel_stock", "read"], ["fuel_stock", "update"]]);
    await saveDepot(updater.supabase, depotInput(type, { id, keeperPersonIds: [person] }));
    expect((await getDepot(updater.supabase, id))?.keeperPersonIds).toEqual([person]);
    await expect(saveDepot(updater.supabase, depotInput(type, { keeperPersonIds: [person] }))).rejects.toBeInstanceOf(PermissionDeniedError);

    const creator = await adminSession([["fuel_stock", "read"], ["fuel_stock", "create"]]);
    const created = await saveDepot(creator.supabase, depotInput(type, { keeperPersonIds: [person] }));
    expect((await getDepot(owner.supabase, created))?.keeperPersonIds).toEqual([person]);
    await expect(saveDepot(creator.supabase, depotInput(type, { id: created, keeperPersonIds: [] }))).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("receipts recorded from the app (services)", () => {
  it("exposes extras and source, keeps them on an admin edit and resolves photos 1-3", async () => {
    const { supabase } = await ownerSession();
    const depotId = await saveDepot(supabase, depotInput(await seedFuelType()));
    const person = await seedPerson();
    const id = await callFuelRpc<string>("fuel_save_receipt", {
      p_actor: null, p_id: null, p_depot_id: depotId, p_received_at: "2026-09-20T03:00:00.000Z", p_litres: 100,
      p_unit_price: 30, p_supplier_name: "ปตท.", p_document_no: "INV-9", p_attachment_path: "app/x/a.jpg", p_note: null,
      p_extra_attachment_paths: ["app/x/b.jpg", "app/x/c.jpg"], p_via: "app", p_person_actor: person,
      p_client_request_id: crypto.randomUUID(),
    });
    expect(await getReceipt(supabase, id)).toMatchObject({
      recordedVia: "app", attachmentPath: "app/x/a.jpg", extraAttachmentPaths: ["app/x/b.jpg", "app/x/c.jpg"],
    });
    expect(await resolveFuelAttachmentPath(supabase, "receipt", id, 1)).toBe("app/x/a.jpg");
    expect(await resolveFuelAttachmentPath(supabase, "receipt", id, 2)).toBe("app/x/b.jpg");
    expect(await resolveFuelAttachmentPath(supabase, "receipt", id, 3)).toBe("app/x/c.jpg");
    expect(await resolveFuelAttachmentPath(supabase, "receipt", id, 4)).toBeNull();

    await saveReceipt(supabase, {
      id, depotId, receivedAt: "2026-09-20T03:00:00.000Z", litres: 120, unitPrice: 31, supplierName: "ปตท.",
      documentNo: "INV-9", attachmentPath: "app/x/a.jpg", note: "แก้ไข",
    });
    expect(await getReceipt(supabase, id)).toMatchObject({
      litres: 120, note: "แก้ไข", recordedVia: "app", extraAttachmentPaths: ["app/x/b.jpg", "app/x/c.jpg"],
    });

    const adminOnly = await saveReceipt(supabase, {
      depotId, receivedAt: "2026-09-20T03:00:00.000Z", litres: 5, unitPrice: 1, supplierName: null, documentNo: null,
      attachmentPath: null, note: null,
    });
    expect(await getReceipt(supabase, adminOnly)).toMatchObject({ recordedVia: "admin", extraAttachmentPaths: [] });
  });
});
