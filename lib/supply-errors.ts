/**
 * Maps errors raised by the `supply_*` Postgres functions
 * (supabase/migrations/20261222090000_supply_inventory.sql) to Thai messages.
 * The functions raise `message = 'SUPPLY_<CODE>'` with an optional JSON `detail`.
 */
export type SupplyErrorCode =
  | "invalid_request"
  | "not_found"
  | "not_pending"
  | "item_unavailable"
  | "insufficient_stock"
  | "note_required"
  | "person_not_found";

export class SupplyError extends Error {
  constructor(
    public readonly code: SupplyErrorCode,
    message: string
  ) {
    super(message);
    this.name = "SupplyError";
  }
}

export interface DbError {
  code?: string;
  message: string;
  details?: string | null;
}

const SIMPLE: Record<string, [SupplyErrorCode, string]> = {
  SUPPLY_INVALID: ["invalid_request", "ข้อมูลไม่ถูกต้อง กรุณาตรวจรายการและจำนวน"],
  SUPPLY_NOT_FOUND: ["not_found", "ไม่พบรายการนี้"],
  SUPPLY_NOT_PENDING: ["not_pending", "คำขอนี้ถูกดำเนินการไปแล้ว กรุณารีเฟรชหน้า"],
  SUPPLY_ITEM_UNAVAILABLE: ["item_unavailable", "มีรายการที่ปิดใช้งานหรือไม่พบในคลัง"],
  SUPPLY_NOTE_REQUIRED: ["note_required", "กรุณาระบุเหตุผลหรือหมายเหตุ"],
  SUPPLY_PERSON_NOT_FOUND: ["person_not_found", "ไม่พบพนักงาน"],
  SUPPLY_LOOKUP_INACTIVE: ["invalid_request", "ประเภทหรือหน่วยนับนี้ถูกปิดใช้งาน กรุณาเปิดใช้งานก่อน"],
  SUPPLY_DUPLICATE_ITEM: ["invalid_request", "มีของชื่อนี้อยู่แล้ว"],
};

function parseDetail(details: string | null | undefined): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed: unknown = JSON.parse(details);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function toSupplyError(error: DbError): Error {
  if (error.message === "SUPPLY_INSUFFICIENT") {
    const detail = parseDetail(error.details);
    const name = typeof detail.item_name === "string" ? detail.item_name : "";
    return new SupplyError(
      "insufficient_stock",
      `"${name}" เหลือ ${Number(detail.available ?? 0)} ไม่พอสำหรับ ${Number(detail.requested ?? 0)}`
    );
  }
  const simple = SIMPLE[error.message];
  return simple ? new SupplyError(simple[0], simple[1]) : new Error(error.message);
}
