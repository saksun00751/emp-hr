import { describe, expect, it } from "vitest";
import {
  normalizePhoneToUsername,
  validateAppPassword,
} from "@/lib/employee-credentials";
import { validateEmployeeName } from "@/lib/employee-input-validation";

/**
 * Employee App Credential (CONTEXT.md, ADR-0004): fast, pure unit tests for
 * the normalization/validation logic — no database, no I/O. Hashing and
 * the service-layer writes are integration-tested in
 * tests/integration/employees.test.ts, same split as
 * tests/unit/permissions.test.ts.
 */

describe("normalizePhoneToUsername", () => {
  it("strips dashes and spaces down to bare digits", () => {
    expect(normalizePhoneToUsername("081-234-5678")).toBe("0812345678");
    expect(normalizePhoneToUsername("081 234 5678")).toBe("0812345678");
  });

  it("accepts a plain 10-digit number unchanged", () => {
    expect(normalizePhoneToUsername("0812345678")).toBe("0812345678");
  });

  it("rejects a number with fewer than 10 digits", () => {
    expect(() => normalizePhoneToUsername("081234567")).toThrow(
      "เบอร์โทรศัพท์ต้องเป็นตัวเลข 10 หลัก"
    );
  });

  it("rejects a number with more than 10 digits", () => {
    expect(() => normalizePhoneToUsername("081234567890")).toThrow(
      "เบอร์โทรศัพท์ต้องเป็นตัวเลข 10 หลัก"
    );
  });

  it("rejects an empty phone number", () => {
    expect(() => normalizePhoneToUsername("")).toThrow(
      "กรุณากรอกเบอร์โทรศัพท์"
    );
  });

  it("rejects letters and symbols instead of silently removing them", () => {
    expect(() => normalizePhoneToUsername("081abc2345678")).toThrow(
      "เบอร์โทรศัพท์ใช้ได้เฉพาะตัวเลข ช่องว่าง และขีดกลาง"
    );
  });

  it("requires a local number beginning with zero", () => {
    expect(() => normalizePhoneToUsername("1812345678")).toThrow(
      "เบอร์โทรศัพท์ต้องขึ้นต้นด้วย 0"
    );
  });
});

describe("validateAppPassword", () => {
  it("returns the trimmed password when long enough", () => {
    expect(validateAppPassword("  secret1  ")).toBe("secret1");
  });

  it("rejects a password shorter than 6 characters", () => {
    expect(() => validateAppPassword("abc12")).toThrow(
      "รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร"
    );
  });

  it("rejects an empty password", () => {
    expect(() => validateAppPassword("")).toThrow(
      "กรุณากรอกรหัสผ่าน"
    );
  });

  it("rejects passwords longer than bcrypt's 72-byte input limit", () => {
    expect(() => validateAppPassword("ก".repeat(25))).toThrow(
      "รหัสผ่านต้องไม่เกิน 72 ไบต์"
    );
  });
});

describe("validateEmployeeName", () => {
  it("accepts Thai and English names and normalizes spaces", () => {
    expect(validateEmployeeName("  ณัฐชา   ใจดี ", "ชื่อ")).toBe("ณัฐชา ใจดี");
    expect(validateEmployeeName("O'Connor", "นามสกุล")).toBe("O'Connor");
  });

  it("rejects digits and unrelated symbols", () => {
    expect(() => validateEmployeeName("สมชาย123", "ชื่อ")).toThrow(
      "ชื่อใช้ได้เฉพาะตัวอักษร เว้นวรรค จุด ขีดกลาง และ apostrophe"
    );
    expect(() => validateEmployeeName("Somchai@", "ชื่อ")).toThrow(
      "ชื่อใช้ได้เฉพาะตัวอักษร เว้นวรรค จุด ขีดกลาง และ apostrophe"
    );
  });

  it("rejects names longer than 100 characters", () => {
    expect(() => validateEmployeeName("ก".repeat(101), "ชื่อ")).toThrow(
      "ชื่อต้องไม่เกิน 100 ตัวอักษร"
    );
  });
});
