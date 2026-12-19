export const MIN_PASSWORD_LENGTH = 8;
/** Supabase Auth (bcrypt) rejects anything longer than this. */
export const MAX_PASSWORD_LENGTH = 72;

export interface PasswordRule {
  label: string;
  error: string;
  met: boolean;
}

/** The rules for a new Owner/Admin password, shared by the forms and the Server Actions. */
export function checkNewPassword(password: string, confirmPassword: string): PasswordRule[] {
  return [
    {
      label: `ยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`,
      error: `รหัสผ่านต้องมีความยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร`,
      met: password.length >= MIN_PASSWORD_LENGTH,
    },
    {
      label: "ใช้ได้เฉพาะภาษาอังกฤษ (A-Z, a-z) และตัวเลข (0-9)",
      error: "รหัสผ่านใช้ได้เฉพาะภาษาอังกฤษและตัวเลขเท่านั้น (ห้ามเว้นวรรค อักขระพิเศษ หรือภาษาไทย)",
      met: /^[A-Za-z0-9]*$/.test(password),
    },
    {
      label: `ยาวไม่เกิน ${MAX_PASSWORD_LENGTH} ตัวอักษร`,
      error: `รหัสผ่านต้องยาวไม่เกิน ${MAX_PASSWORD_LENGTH} ตัวอักษร`,
      met: password.length <= MAX_PASSWORD_LENGTH,
    },
    {
      label: "รหัสผ่านทั้งสองช่องตรงกัน",
      error: "รหัสผ่านไม่ตรงกัน",
      met: password !== "" && password === confirmPassword,
    },
  ];
}

export function newPasswordError(password: string, confirmPassword: string): string | null {
  return checkNewPassword(password, confirmPassword).find((rule) => !rule.met)?.error ?? null;
}
