"use server";

import { revalidatePath } from "next/cache";
import { bangkokLocalToIso } from "@/lib/attendance-admin";
import { requireFuel } from "@/lib/fuel/access";
import { uploadFuelAttachment } from "@/lib/fuel/attachments";
import { deleteDepot, saveDepot, setDepotActive, setDepotKeepers } from "@/lib/fuel/depots";
import { deleteFuelType, saveFuelType } from "@/lib/fuel/fuel-types";
import { deleteTransfer, getTransfer, saveTransfer, type FuelTransfer } from "@/lib/fuel/transfers";
import { deleteIssue, getIssue, getLastOdometer, saveIssue, type FuelIssue } from "@/lib/fuel/issues";
import { deleteReceipt, findReceiptsByDocumentNo, getReceipt, saveReceipt, type FuelReceipt } from "@/lib/fuel/receipts";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Thin wrappers around lib/fuel/*, same precedent as app/admin/vehicles/actions.ts. */
export interface FuelActionState {
  error?: string;
  notice?: string;
}

const str = (formData: FormData, key: string) => formData.get(key)?.toString().trim() || null;
const num = (formData: FormData, key: string) => {
  const raw = str(formData, key);
  return raw === null ? NaN : Number(raw.replace(/,/g, ""));
};
const optionalNum = (formData: FormData, key: string) => (str(formData, key) === null ? null : num(formData, key));

function file(formData: FormData, key: string): File | null {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}

/**
 * A client-submitted "existing" file path is only honoured when it equals the
 * path already stored on this record; anything else clears the file. This
 * stops a caller attaching another record's file (or any bucket object).
 */
async function keptPath(submitted: string | null, stored: string | null | undefined): Promise<string | null> {
  return submitted && submitted === (stored ?? null) ? submitted : null;
}

function fail(err: unknown, fallback: string): FuelActionState {
  return { error: err instanceof Error ? err.message : fallback };
}

function done(notice: string): FuelActionState {
  revalidatePath("/admin/fuel", "layout");
  return { notice };
}

export async function saveReceiptAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    // Gate before any upload: this action is a public endpoint.
    await requireFuel(supabase, "fuel_stock", id ? "update" : "create");
    const upload = file(formData, "attachment");
    const attachmentPath = upload
      ? await uploadFuelAttachment("receipts", upload)
      : await keptPath(str(formData, "existingAttachmentPath"), id ? (await getReceipt(supabase, id))?.attachmentPath : null);
    await saveReceipt(supabase, {
      id,
      depotId: str(formData, "depotId") ?? "",
      receivedAt: bangkokLocalToIso(str(formData, "receivedAt") ?? ""),
      litres: num(formData, "litres"),
      unitPrice: num(formData, "unitPrice"),
      supplierName: str(formData, "supplierName"),
      documentNo: str(formData, "documentNo"),
      attachmentPath,
      note: str(formData, "note"),
    });
    return done(id ? "แก้ไขรายการรับน้ำมันแล้ว" : "บันทึกรับน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกรายการรับน้ำมันได้");
  }
}

export async function saveIssueAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    await requireFuel(supabase, "fuel_records", id ? "update" : "create");
    const upload = file(formData, "photo");
    const photoPath = upload
      ? await uploadFuelAttachment("issues", upload)
      : await keptPath(str(formData, "existingPhotoPath"), id ? (await getIssue(supabase, id))?.photoPath : null);
    await saveIssue(supabase, {
      id,
      depotId: str(formData, "depotId") ?? "",
      vehicleId: str(formData, "vehicleId") ?? "",
      employeeId: str(formData, "employeeId") ?? "",
      issuedAt: bangkokLocalToIso(str(formData, "issuedAt") ?? ""),
      litres: num(formData, "litres"),
      odometer: optionalNum(formData, "odometer"),
      photoPath,
      note: str(formData, "note"),
    });
    return done(id ? "แก้ไขรายการจ่ายน้ำมันแล้ว" : "บันทึกจ่ายน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกรายการจ่ายน้ำมันได้");
  }
}

export async function saveTransferAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    // Gate before any upload: this action is a public endpoint.
    await requireFuel(supabase, "fuel_stock", id ? "update" : "create");
    const upload = file(formData, "photo");
    const photoPath = upload
      ? await uploadFuelAttachment("transfers", upload)
      : await keptPath(str(formData, "existingPhotoPath"), id ? (await getTransfer(supabase, id))?.photoPath : null);
    await saveTransfer(supabase, {
      id,
      fromDepotId: str(formData, "fromDepotId") ?? "",
      toDepotId: str(formData, "toDepotId") ?? "",
      transferredAt: bangkokLocalToIso(str(formData, "transferredAt") ?? ""),
      litres: num(formData, "litres"),
      photoPath,
      note: str(formData, "note"),
    });
    return done(id ? "แก้ไขรายการย้ายน้ำมันแล้ว" : "บันทึกการย้ายน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกการย้ายน้ำมันได้");
  }
}

export async function deleteRecordAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id") ?? "";
  try {
    const kind = str(formData, "kind");
    if (kind === "receipt") await deleteReceipt(supabase, id);
    else if (kind === "transfer") await deleteTransfer(supabase, id);
    else await deleteIssue(supabase, id);
    return done("ลบรายการแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบรายการได้");
  }
}

export async function loadRecordAction(
  kind: "receipt" | "issue" | "transfer",
  id: string
): Promise<{ receipt?: FuelReceipt; issue?: FuelIssue; transfer?: FuelTransfer; error?: string }> {
  const supabase = await createServerActionSupabaseClient();
  try {
    if (kind === "receipt") {
      const receipt = await getReceipt(supabase, id);
      return receipt ? { receipt } : { error: "ไม่พบรายการนี้" };
    }
    if (kind === "transfer") {
      const transfer = await getTransfer(supabase, id);
      return transfer ? { transfer } : { error: "ไม่พบรายการนี้" };
    }
    const issue = await getIssue(supabase, id);
    return issue ? { issue } : { error: "ไม่พบรายการนี้" };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถโหลดรายการได้" };
  }
}

/** Returns a warning string when other receipts share this document number. */
export async function checkDocumentNoAction(documentNo: string, excludeId: string | null): Promise<string | null> {
  const supabase = await createServerActionSupabaseClient();
  try {
    const matches = await findReceiptsByDocumentNo(supabase, documentNo, excludeId);
    if (matches.length === 0) return null;
    return `เลขที่เอกสารนี้ถูกใช้แล้ว ${matches.length} รายการ (${matches.map((m) => m.depotName).join(", ")}) — ยังบันทึกได้`;
  } catch {
    return null;
  }
}

export async function lastOdometerAction(vehicleId: string, excludeId: string | null): Promise<number | null> {
  const supabase = await createServerActionSupabaseClient();
  try {
    return await getLastOdometer(supabase, vehicleId, excludeId);
  } catch {
    return null;
  }
}

export async function saveDepotAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    await saveDepot(supabase, {
      id,
      name: str(formData, "name") ?? "",
      fuelTypeId: str(formData, "fuelTypeId") ?? "",
      capacityLitres: num(formData, "capacityLitres"),
      lowStockLitres: num(formData, "lowStockLitres"),
      openingBalanceLitres: num(formData, "openingBalanceLitres"),
      isActive: formData.get("isActive") !== "false",
      // Keepers are managed on /admin/fuel/keepers; leave them unchanged here.
      keeperPersonIds: null,
    });
    return done(id ? "แก้ไขคลังแล้ว" : "สร้างคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกคลังได้");
  }
}

export async function setDepotKeepersAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const personIds = formData.getAll("personIds").filter((v): v is string => typeof v === "string" && v !== "");
  try {
    await setDepotKeepers(supabase, str(formData, "depotId") ?? "", personIds);
    revalidatePath("/admin/fuel/keepers");
    revalidatePath("/admin/fuel/settings");
    return done("บันทึกผู้จัดการคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกผู้จัดการคลังได้");
  }
}

export async function setDepotActiveAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const active = formData.get("isActive") === "true";
  try {
    await setDepotActive(supabase, str(formData, "id") ?? "", active);
    return done(active ? "เปิดใช้งานคลังแล้ว" : "ปิดใช้งานคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถเปลี่ยนสถานะคลังได้");
  }
}

export async function deleteDepotAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteDepot(supabase, str(formData, "id") ?? "");
    return done("ลบคลังแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบคลังได้");
  }
}

export async function saveFuelTypeAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  const id = str(formData, "id");
  try {
    await saveFuelType(supabase, {
      id,
      name: str(formData, "name") ?? "",
      isActive: formData.get("isActive") !== "false",
    });
    return done(id ? "แก้ไขชนิดน้ำมันแล้ว" : "เพิ่มชนิดน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถบันทึกชนิดน้ำมันได้");
  }
}

export async function deleteFuelTypeAction(_prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await deleteFuelType(supabase, str(formData, "id") ?? "");
    return done("ลบชนิดน้ำมันแล้ว");
  } catch (err) {
    return fail(err, "ไม่สามารถลบชนิดน้ำมันได้");
  }
}
