import { describe, expect, it } from "vitest";
import { FuelError, fuelErrorMessage, toFuelError } from "@/lib/fuel/errors";

const detail = (value: object) => JSON.stringify(value);

describe("fuelErrorMessage", () => {
  it("explains insufficient stock with the shortfall", () => {
    expect(
      fuelErrorMessage({
        message: "FUEL_INSUFFICIENT",
        details: detail({ depot_name: "คลัง A", balance_after: -80, capacity: 1000 }),
      })
    ).toBe('คลัง "คลัง A" มีน้ำมันไม่พอ ขาดอีก 80.00 ลิตร');
  });

  it("explains over-capacity with the excess", () => {
    expect(
      fuelErrorMessage({
        message: "FUEL_OVER_CAPACITY",
        details: detail({ depot_name: "คลัง A", balance_after: 1250.5, capacity: 1000 }),
      })
    ).toBe('คลัง "คลัง A" จะเกินความจุ 1,000.00 ลิตร ไป 250.50 ลิตร');
  });

  it.each([
    ["FUEL_DEPOT_INACTIVE", { depot_name: "B" }, 'คลัง "B" ถูกปิดใช้งานแล้ว'],
    ["FUEL_VEHICLE_INACTIVE", {}, "รถคันนี้ถูกปลดระวางแล้ว"],
    ["FUEL_TYPE_INACTIVE", {}, "ชนิดน้ำมันนี้ถูกปิดใช้งานแล้ว"],
    ["FUEL_TYPE_LOCKED", { depot_name: "B" }, 'เปลี่ยนชนิดน้ำมันของคลัง "B" ไม่ได้ เพราะมีรายการรับ จ่าย หรือย้ายแล้ว'],
    ["FUEL_DEPOT_HAS_RECORDS", { depot_name: "B" }, 'ลบคลัง "B" ไม่ได้ เพราะมีรายการรับ จ่าย หรือย้ายแล้ว ให้ปิดใช้งานแทน'],
    ["FUEL_TYPE_IN_USE", {}, "ลบชนิดน้ำมันนี้ไม่ได้ เพราะมีคลังใช้อยู่"],
    ["FUEL_NOT_FOUND", {}, "ไม่พบรายการนี้"],
    ["FUEL_SAME_DEPOT", {}, "คลังต้นทางและปลายทางต้องเป็นคนละคลัง"],
    ["FUEL_TYPE_MISMATCH", {}, "ชนิดน้ำมันของสองคลังไม่ตรงกัน"],
    ["FUEL_KEEPER_INVALID", {}, "ผู้ดูแลคลังที่เลือกไม่ถูกต้อง กรุณาเลือกพนักงานใหม่"],
  ])("maps %s", (message, d, expected) => {
    expect(fuelErrorMessage({ message, details: detail(d) })).toBe(expected);
  });

  it("maps Postgres constraint codes", () => {
    expect(fuelErrorMessage({ code: "23505", message: "duplicate key" })).toBe("ชื่อนี้ถูกใช้แล้ว");
    expect(fuelErrorMessage({ code: "23503", message: "fk" })).toBe("ไม่พบข้อมูลที่เลือก");
    expect(fuelErrorMessage({ code: "23514", message: "check" })).toBe("ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบตัวเลขอีกครั้ง");
  });

  it("falls back for unknown errors and unparseable details", () => {
    expect(fuelErrorMessage({ message: "boom", details: "not json" })).toBe("ไม่สามารถบันทึกข้อมูลน้ำมันได้");
  });
});

describe("toFuelError", () => {
  it("keeps the FUEL_ code and the Thai message", () => {
    const err = toFuelError({ message: "FUEL_NOT_FOUND" });
    expect(err).toBeInstanceOf(FuelError);
    expect(err.code).toBe("FUEL_NOT_FOUND");
    expect(err.message).toBe("ไม่พบรายการนี้");
  });

  it("uses the Postgres code when there is no FUEL_ code", () => {
    expect(toFuelError({ code: "23505", message: "dup" }).code).toBe("23505");
  });
});
