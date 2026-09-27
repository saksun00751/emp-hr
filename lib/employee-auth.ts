import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { hashAppPassword, normalizePhoneToUsername, validateAppPassword } from "./employee-credentials";
import { ACCESS_TOKEN_TTL_SECONDS, signEmployeeAppAccessToken } from "./employee-app-auth";

/**
 * Employee App login/session (ADR-0009, CONTEXT.md's Employee App Access
 * Token): verifies the Employee App Credential directly against `people`
 * and issues this system's own tokens. Deliberately separate from
 * `lib/auth.ts`'s Owner/Admin Auth Login — Employees have no `auth.users`
 * row (ADR-0004), so there is no Supabase Auth session to delegate to here.
 *
 * Every failure mode (unknown phone, wrong password, inactive employment)
 * throws the same generic error, same "no enumeration" posture as
 * `signInWithUsername`'s `GENERIC_LOGIN_ERROR` — a caller can't tell which
 * case occurred.
 */

export const GENERIC_EMPLOYEE_LOGIN_ERROR = "เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง";
const GENERIC_REFRESH_ERROR = "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่";

/** 30 days. Rotated on every successful refresh (see `refresh` below). */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type EmployeeAuthErrorCode = "invalid_credentials" | "invalid_refresh_token" | "invalid_password";

const EMPLOYEE_AUTH_ERROR_MESSAGES: Record<EmployeeAuthErrorCode, string> = {
  invalid_credentials: GENERIC_EMPLOYEE_LOGIN_ERROR,
  invalid_refresh_token: GENERIC_REFRESH_ERROR,
  invalid_password: "รหัสผ่านไม่ถูกต้อง",
};

/**
 * Same `.code` shape as `EmployeeAppAuthError`. Message
 * defaults to a fixed one per code, same as that one, but can be
 * overridden — `invalid_password` needs `validateAppPassword`'s specific
 * reason (empty vs. too short), the same way `AttendanceError`'s
 * `out_of_radius` needs a dynamic distance figure.
 */
export class EmployeeAuthError extends Error {
  constructor(
    public readonly code: EmployeeAuthErrorCode,
    message: string = EMPLOYEE_AUTH_ERROR_MESSAGES[code]
  ) {
    super(message);
    this.name = "EmployeeAuthError";
  }
}

export interface EmployeeAppTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
  mustChangePassword: boolean;
}

function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** High-entropy opaque token, not a JWT — only ever compared by its stored hash. */
function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

async function issueSession(
  personId: string,
  mustChangePassword: boolean
): Promise<EmployeeAppTokens> {
  const admin = createServiceRoleSupabaseClient();
  const refreshToken = generateRefreshToken();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();

  const { error } = await admin.from("employee_app_sessions").insert({
    person_id: personId,
    refresh_token_hash: hashRefreshToken(refreshToken),
    expires_at: expiresAt,
  });

  if (error) {
    throw new Error(error.message);
  }

  const accessToken = await signEmployeeAppAccessToken(personId);
  return {
    accessToken,
    refreshToken,
    accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
    mustChangePassword,
  };
}

/**
 * Signs in an employee who was already identified by a trusted channel (a linked LINE account), applying the
 * same gates as a password login: not anonymized and `probation`/`active` employment. Same generic failure.
 */
export async function loginVerifiedPerson(personId: string): Promise<EmployeeAppTokens> {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error } = await admin
    .from("people")
    .select("id, app_must_change_password")
    .eq("id", personId)
    .is("anonymized_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!person) throw new EmployeeAuthError("invalid_credentials");

  const { data: employment, error: employmentError } = await admin
    .from("employments")
    .select("status")
    .eq("person_id", personId)
    .maybeSingle();
  if (employmentError) throw new Error(employmentError.message);
  if (!employment || !["probation", "active"].includes(employment.status)) throw new EmployeeAuthError("invalid_credentials");

  return issueSession(person.id, person.app_must_change_password ?? true);
}

/**
 * Employee App login: phone + password against the Employee App Credential,
 * gated on `probation`/`active` employment. Returns a fresh access + refresh
 * token pair on success.
 */
export async function login(phone: string, password: string): Promise<EmployeeAppTokens> {
  const admin = createServiceRoleSupabaseClient();

  let username: string;
  try {
    username = normalizePhoneToUsername(phone);
  } catch {
    throw new EmployeeAuthError("invalid_credentials");
  }

  const { data: person, error: personError } = await admin
    .from("people")
    .select("id, app_password_hash, app_must_change_password")
    .eq("app_username", username)
    .is("anonymized_at", null)
    .maybeSingle();

  if (personError) {
    throw new Error(personError.message);
  }
  if (!person || !person.app_password_hash) {
    throw new EmployeeAuthError("invalid_credentials");
  }

  const passwordMatches = await bcrypt.compare(password, person.app_password_hash);
  if (!passwordMatches) {
    throw new EmployeeAuthError("invalid_credentials");
  }

  const { data: employment, error: employmentError } = await admin
    .from("employments")
    .select("status")
    .eq("person_id", person.id)
    .maybeSingle();

  if (employmentError) {
    throw new Error(employmentError.message);
  }
  if (!employment || !["probation", "active"].includes(employment.status)) {
    throw new EmployeeAuthError("invalid_credentials");
  }

  return issueSession(person.id, person.app_must_change_password ?? true);
}

/**
 * Exchanges a valid, unrevoked, unexpired refresh token for a new access
 * token. Rotates the refresh token in the same call (updates the stored
 * hash in place) so a given refresh token value is single-use: replaying an
 * already-used one fails the same way an expired one does.
 */
export async function refresh(refreshToken: string): Promise<EmployeeAppTokens> {
  const admin = createServiceRoleSupabaseClient();
  const hash = hashRefreshToken(refreshToken);

  const { data: session, error } = await admin
    .from("employee_app_sessions")
    .select("id, person_id, expires_at, revoked_at")
    .eq("refresh_token_hash", hash)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
    throw new EmployeeAuthError("invalid_refresh_token");
  }

  // Re-check employment status on every refresh, not just at login: an
  // Employee suspended/terminated after logging in must not be able to
  // keep minting fresh access tokens for the rest of the refresh token's
  // 30-day life. Revoke the session outright rather than merely refusing
  // this one refresh, so a later status change back to active can't
  // resurrect an old, already-flagged session.
  const { data: employment, error: employmentError } = await admin
    .from("employments")
    .select("status")
    .eq("person_id", session.person_id)
    .maybeSingle();

  if (employmentError) {
    throw new Error(employmentError.message);
  }
  if (!employment || !["probation", "active"].includes(employment.status)) {
    await admin
      .from("employee_app_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", session.id);
    throw new EmployeeAuthError("invalid_refresh_token");
  }

  const newRefreshToken = generateRefreshToken();
  const newExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();

  const { error: updateError } = await admin
    .from("employee_app_sessions")
    .update({
      refresh_token_hash: hashRefreshToken(newRefreshToken),
      expires_at: newExpiresAt,
      updated_at: new Date().toISOString(),
    })
    .eq("id", session.id);

  if (updateError) {
    throw new Error(updateError.message);
  }

  const { data: person, error: personError } = await admin
    .from("people")
    .select("app_must_change_password")
    .eq("id", session.person_id)
    .maybeSingle();

  if (personError) {
    throw new Error(personError.message);
  }

  const accessToken = await signEmployeeAppAccessToken(session.person_id);
  return {
    accessToken,
    refreshToken: newRefreshToken,
    accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
    mustChangePassword: person?.app_must_change_password ?? false,
  };
}

/**
 * Revokes a refresh token so it (and any future rotation of it) can never
 * be exchanged again. Idempotent/no-op on an unknown or already-revoked
 * token — logout never reports whether a token existed.
 */
export async function logout(refreshToken: string): Promise<void> {
  const admin = createServiceRoleSupabaseClient();
  const hash = hashRefreshToken(refreshToken);

  const { error } = await admin
    .from("employee_app_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("refresh_token_hash", hash)
    .is("revoked_at", null);

  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Self-service completion of the forced-password-change flow (mirrors
 * `lib/auth.ts`'s Owner/Admin `changePassword`, but for the Employee App
 * Credential instead of Supabase Auth): sets a new password and clears
 * `app_must_change_password`. Always scoped to exactly `personId`, which
 * must come from a verified Employee App Access Token — there is no
 * "change someone else's password" path here (that's the Admin-only
 * `resetEmployeeAppPassword` in `lib/employees.ts`).
 */
export async function changePassword(personId: string, newPassword: string): Promise<void> {
  let password: string;
  try {
    password = validateAppPassword(newPassword);
  } catch (validationError) {
    throw new EmployeeAuthError(
      "invalid_password",
      validationError instanceof Error ? validationError.message : undefined
    );
  }
  const passwordHash = await hashAppPassword(password);

  const admin = createServiceRoleSupabaseClient();
  const { error } = await admin
    .from("people")
    .update({
      app_password_hash: passwordHash,
      app_must_change_password: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", personId);

  if (error) {
    throw new Error(error.message);
  }
}
