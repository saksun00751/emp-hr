import { describe, expect, it } from "vitest";
import { callFuelRpc } from "@/lib/fuel/access";
import { listLedger, saveDepot } from "@/lib/fuel/depots";
import { saveIssue } from "@/lib/fuel/issues";
import { saveReceipt } from "@/lib/fuel/receipts";
import { resolveFuelAttachmentPath } from "@/lib/fuel/attachment-path";
import { PermissionDeniedError } from "@/lib/permissions";
import { adminSession, ownerSession, seedFuelType, seedPerson, seedVehicle, unique } from "./fuel-helpers";

const FROM = "2026-09-01T00:00:00.000Z";
const TO = "2026-10-01T00:00:00.000Z";

async function setup() {
  const { supabase } = await ownerSession();
  const depotId = await saveDepot(supabase, {
    name: unique("คลัง"),
    fuelTypeId: await seedFuelType(),
    capacityLitres: 5000,
    lowStockLitres: 0,
    openingBalanceLitres: 500,
    isActive: true,
  });
  return { supabase, depotId, vehicleId: await seedVehicle(), personId: await seedPerson() };
}

describe("ledger app fields", () => {
  it("shows photo count, meters and source for app, admin and receipt rows", async () => {
    const { supabase, depotId, vehicleId, personId } = await setup();
    const paths = [1, 2, 3].map((n) => `app/${personId}/${crypto.randomUUID()}-${n}.png`);
    const appId = await callFuelRpc<string>("fuel_save_issue", {
      p_actor: null,
      p_id: null,
      p_depot_id: depotId,
      p_vehicle_id: vehicleId,
      p_employee_id: personId,
      p_issued_at: "2026-09-10T03:00:00.000Z",
      p_litres: 45,
      p_odometer: null,
      p_photo_path: paths[0],
      p_note: null,
      p_meter_before: 12480,
      p_meter_after: 12525,
      p_extra_photo_paths: paths.slice(1),
      p_via: "app",
      p_person_actor: personId,
      p_client_request_id: crypto.randomUUID(),
    });
    const adminId = await saveIssue(supabase, {
      depotId,
      vehicleId,
      employeeId: personId,
      issuedAt: "2026-09-11T03:00:00.000Z",
      litres: 10,
      odometer: null,
      photoPath: "admin/one.png",
      note: null,
    });
    const receiptId = await saveReceipt(supabase, {
      depotId,
      receivedAt: "2026-09-09T03:00:00.000Z",
      litres: 100,
      unitPrice: 30,
      supplierName: null,
      documentNo: null,
      attachmentPath: "receipts/doc.pdf",
      note: null,
    });

    const rows = await listLedger(supabase, { depotId, fromIso: FROM, toIso: TO });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(appId)).toMatchObject({ fileCount: 3, hasFile: true, meterBefore: 12480, meterAfter: 12525, recordedVia: "app" });
    expect(byId.get(adminId)).toMatchObject({ fileCount: 1, hasFile: true, meterBefore: null, meterAfter: null, recordedVia: "admin" });
    expect(byId.get(receiptId)).toMatchObject({ fileCount: 1, hasFile: true, meterBefore: null, meterAfter: null, recordedVia: "admin" });
  });

  it("names the employee (marked แอป) as the recorder of an app issue, and the admin for an admin issue", async () => {
    const { supabase, depotId, vehicleId, personId } = await setup();
    const path = `app/${personId}/${crypto.randomUUID()}.png`;
    const appId = await callFuelRpc<string>("fuel_save_issue", {
      p_actor: null, p_id: null, p_depot_id: depotId, p_vehicle_id: vehicleId, p_employee_id: personId,
      p_issued_at: "2026-09-10T03:00:00.000Z", p_litres: 5, p_odometer: null, p_photo_path: path, p_note: null,
      p_meter_before: 100, p_meter_after: 105, p_extra_photo_paths: [], p_via: "app",
      p_person_actor: personId, p_client_request_id: crypto.randomUUID(),
    });
    const adminId = await saveIssue(supabase, {
      depotId, vehicleId, employeeId: personId, issuedAt: "2026-09-11T03:00:00.000Z",
      litres: 5, odometer: null, photoPath: null, note: null,
    });

    const rows = await listLedger(supabase, { depotId, fromIso: FROM, toIso: TO });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(appId)?.recordedBy).toMatch(/ \(แอป\)$/);
    expect(byId.get(adminId)?.recordedBy).toMatch(/^fuel-owner-/);
  });
});

describe("admin attachment path resolution", () => {
  it("resolves photos 1-3 of an app issue from the record and rejects the rest", async () => {
    const { supabase, depotId, vehicleId, personId } = await setup();
    const paths = [1, 2, 3].map((n) => `app/${personId}/${crypto.randomUUID()}-${n}.png`);
    const issueId = await callFuelRpc<string>("fuel_save_issue", {
      p_actor: null, p_id: null, p_depot_id: depotId, p_vehicle_id: vehicleId, p_employee_id: personId,
      p_issued_at: "2026-09-10T03:00:00.000Z", p_litres: 45, p_odometer: null, p_photo_path: paths[0], p_note: null,
      p_meter_before: 12480, p_meter_after: 12525, p_extra_photo_paths: paths.slice(1),
      p_via: "app", p_person_actor: personId, p_client_request_id: crypto.randomUUID(),
    });
    const receiptId = await saveReceipt(supabase, {
      depotId, receivedAt: "2026-09-09T03:00:00.000Z", litres: 100, unitPrice: 30,
      supplierName: null, documentNo: null, attachmentPath: "receipts/doc.pdf", note: null,
    });

    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 1)).toBe(paths[0]);
    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 2)).toBe(paths[1]);
    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 3)).toBe(paths[2]);
    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 4)).toBeNull();
    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 0)).toBeNull();
    expect(await resolveFuelAttachmentPath(supabase, "receipt", receiptId, 1)).toBe("receipts/doc.pdf");
    expect(await resolveFuelAttachmentPath(supabase, "receipt", receiptId, 2)).toBeNull();
    expect(await resolveFuelAttachmentPath(supabase, "other", issueId, 1)).toBeNull();
  });

  it("returns null for a missing extra photo and stays permission-gated", async () => {
    const { supabase, depotId, vehicleId, personId } = await setup();
    const issueId = await saveIssue(supabase, {
      depotId, vehicleId, employeeId: personId, issuedAt: "2026-09-11T03:00:00.000Z",
      litres: 10, odometer: null, photoPath: "admin/one.png", note: null,
    });
    expect(await resolveFuelAttachmentPath(supabase, "issue", issueId, 2)).toBeNull();
    const { supabase: noGrants } = await adminSession([]);
    await expect(resolveFuelAttachmentPath(noGrants, "issue", issueId, 1)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
