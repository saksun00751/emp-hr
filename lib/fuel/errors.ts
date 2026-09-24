/**
 * Maps errors raised by the `fuel_*` Postgres functions
 * (supabase/migrations/20260925090000_rebuild_fuel_module.sql) to Thai
 * messages. The functions raise `message = 'FUEL_<CODE>'` with a JSON
 * `detail`; PostgREST surfaces that as `{ message, details, code }`.
 */
export class FuelError extends Error {
  constructor(
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "FuelError";
  }
}

export interface DbError {
  code?: string;
  message: string;
  details?: string | null;
}

const litres = (value: unknown) =>
  Number(value ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseDetail(details: string | null | undefined): Record<string, unknown> {
  if (!details) return {};
  try {
    const parsed: unknown = JSON.parse(details);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function fuelErrorMessage(error: DbError): string {
  const detail = parseDetail(error.details);
  const depot = typeof detail.depot_name === "string" ? detail.depot_name : "";

  switch (error.message) {
    case "FUEL_INSUFFICIENT":
      return `คลัง "${depot}" มีน้ำมันไม่พอ ขาดอีก ${litres(-Number(detail.balance_after))} ลิตร`;
    case "FUEL_OVER_CAPACITY":
      return `คลัง "${depot}" จะเกินความจุ ${litres(detail.capacity)} ลิตร ไป ${litres(
        Number(detail.balance_after) - Number(detail.capacity)
      )} ลิตร`;
    case "FUEL_DEPOT_INACTIVE":
      return `คลัง "${depot}" ถูกปิดใช้งานแล้ว`;
    case "FUEL_VEHICLE_INACTIVE":
      return "รถคันนี้ถูกปลดระวางแล้ว";
    case "FUEL_TYPE_INACTIVE":
      return "ชนิดน้ำมันนี้ถูกปิดใช้งานแล้ว";
    case "FUEL_TYPE_LOCKED":
      return `เปลี่ยนชนิดน้ำมันของคลัง "${depot}" ไม่ได้ เพราะมีรายการรับ จ่าย หรือย้ายแล้ว`;
    case "FUEL_DEPOT_HAS_RECORDS":
      return `ลบคลัง "${depot}" ไม่ได้ เพราะมีรายการรับ จ่าย หรือย้ายแล้ว ให้ปิดใช้งานแทน`;
    case "FUEL_TYPE_IN_USE":
      return "ลบชนิดน้ำมันนี้ไม่ได้ เพราะมีคลังใช้อยู่";
    case "FUEL_SAME_DEPOT":
      return "คลังต้นทางและปลายทางต้องเป็นคนละคลัง";
    case "FUEL_TYPE_MISMATCH":
      return "ชนิดน้ำมันของสองคลังไม่ตรงกัน";
    case "FUEL_KEEPER_INVALID":
      return "ผู้ดูแลคลังที่เลือกไม่ถูกต้อง กรุณาเลือกพนักงานใหม่";
    case "FUEL_NOT_FOUND":
      return "ไม่พบรายการนี้";
  }

  if (error.code === "23505") return "ชื่อนี้ถูกใช้แล้ว";
  if (error.code === "23503") return "ไม่พบข้อมูลที่เลือก";
  if (error.code === "23514") return "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบตัวเลขอีกครั้ง";
  return "ไม่สามารถบันทึกข้อมูลน้ำมันได้";
}

export function toFuelError(error: DbError): FuelError {
  const code = error.message.startsWith("FUEL_") ? error.message : (error.code ?? "UNKNOWN");
  return new FuelError(code, fuelErrorMessage(error));
}
