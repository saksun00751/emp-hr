export const MAX_EMPLOYEE_NAME_LENGTH = 100;
export const MIN_APP_PASSWORD_LENGTH = 6;
export const MAX_APP_PASSWORD_BYTES = 72;

const EMPLOYEE_NAME_PATTERN = /^[\p{L}\p{M}]+(?:[ .'’\-][\p{L}\p{M}]+)*$/u;
const PHONE_INPUT_PATTERN = /^[0-9 -]+$/;

export function validateEmployeeName(value: string, label: "ชื่อ" | "นามสกุล") {
  const normalized = value.trim().replace(/\s+/g, " ");

  if (!normalized) {
    throw new Error(`กรุณากรอก${label}`);
  }
  if (normalized.length > MAX_EMPLOYEE_NAME_LENGTH) {
    throw new Error(`${label}ต้องไม่เกิน ${MAX_EMPLOYEE_NAME_LENGTH} ตัวอักษร`);
  }
  if (!EMPLOYEE_NAME_PATTERN.test(normalized)) {
    throw new Error(`${label}ใช้ได้เฉพาะตัวอักษร เว้นวรรค จุด ขีดกลาง และ apostrophe`);
  }

  return normalized;
}

/** Accepts common visual separators, then returns a Thai-style 10-digit login username. */
export function normalizeEmployeePhone(phone: string): string {
  const input = phone.trim();

  if (!input) {
    throw new Error("กรุณากรอกเบอร์โทรศัพท์");
  }
  if (!PHONE_INPUT_PATTERN.test(input)) {
    throw new Error("เบอร์โทรศัพท์ใช้ได้เฉพาะตัวเลข ช่องว่าง และขีดกลาง");
  }

  const digits = input.replace(/[ -]/g, "");
  if (digits.length !== 10) {
    throw new Error("เบอร์โทรศัพท์ต้องเป็นตัวเลข 10 หลัก");
  }
  if (!digits.startsWith("0")) {
    throw new Error("เบอร์โทรศัพท์ต้องขึ้นต้นด้วย 0");
  }

  return digits;
}

export function validateTemporaryAppPassword(password: string): string {
  const trimmed = password.trim();

  if (!trimmed) {
    throw new Error("กรุณากรอกรหัสผ่าน");
  }
  if (trimmed.length < MIN_APP_PASSWORD_LENGTH) {
    throw new Error(
      `รหัสผ่านต้องมีความยาวอย่างน้อย ${MIN_APP_PASSWORD_LENGTH} ตัวอักษร`
    );
  }
  if (new TextEncoder().encode(trimmed).length > MAX_APP_PASSWORD_BYTES) {
    throw new Error(`รหัสผ่านต้องไม่เกิน ${MAX_APP_PASSWORD_BYTES} ไบต์`);
  }

  return trimmed;
}
