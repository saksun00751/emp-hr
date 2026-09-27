import bcrypt from "bcryptjs";
import {
  normalizeEmployeePhone,
  validateTemporaryAppPassword,
} from "./employee-input-validation";

export { MIN_APP_PASSWORD_LENGTH } from "./employee-input-validation";

/**
 * Employee App Credential (CONTEXT.md, ADR-0004): the username (an
 * Employee's phone number, normalized to bare digits) and password hash
 * held on the `people` record, set by an Admin at Employee creation or
 * reset, for the External App to authenticate with. This system never
 * verifies the credential itself — only the External App does.
 *
 * Pure normalization/validation logic lives here with no I/O, same split
 * as lib/permissions.ts's `hasPermission`/`canPerform` — unit-tested in
 * tests/unit/employee-credentials.test.ts. The service-layer writes
 * (lib/employees.ts's `createEmployee`/`resetEmployeeAppPassword`) are
 * integration-tested against a real database.
 */

/** Strips a phone number down to bare digits for use as the App Credential username. */
export function normalizePhoneToUsername(phone: string): string {
  return normalizeEmployeePhone(phone);
}

/** Validates the plaintext password an Admin types for an Employee's App Credential. */
export function validateAppPassword(password: string): string {
  return validateTemporaryAppPassword(password);
}

/**
 * Hashed at the application layer with bcrypt, not Supabase Auth or
 * pgcrypto — Employees have no `auth.users` row to hash into (ADR-0004).
 * This makes bcrypt support a hard dependency for the External App's own
 * login verification.
 */
export async function hashAppPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}
