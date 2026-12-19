import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { createServerSupabaseClient } from "./supabase/server";
import { normalizeContactPhone } from "./contact-phone";

/**
 * Owner/Admin authentication (Auth Login, per CONTEXT.md). Implements
 * ADR-0001: Owners/Admins sign in with a username + password, never an
 * email, but Supabase Auth itself only understands `email` — so every
 * account's real `auth.users.email` is a synthetic, never-emailed address
 * derived deterministically from its username.
 *
 * This is the single source of truth for that derivation — every other
 * place that needs it (the `profiles.synthetic_email` generated column,
 * the seed script) either mirrors this exact suffix or, in the seed
 * script's case, calls this function directly. Do not reimplement the
 * `@internal.local` suffix elsewhere.
 */
export function usernameToSyntheticEmail(username: string): string {
  return `${username.trim().toLowerCase()}@internal.local`;
}

/**
 * Deliberately identical for "no such username" and "wrong password" (the
 * ticket's no-username-enumeration requirement). Supabase Auth's own
 * `signInWithPassword` already returns the same generic error for both
 * cases at the API level — since we derive the email instead of looking a
 * username up first, there is no separate query that could leak which case
 * occurred, and this message never varies regardless of which failure
 * Supabase reports.
 */
export const GENERIC_LOGIN_ERROR = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  role: "owner" | "admin";
  contact_phone: string | null;
  must_change_password: boolean;
  is_active: boolean;
  /**
   * Ticket 06: personal dark/light preference for the admin panel UI.
   * `null` = no preference set yet, shown as
   * light (see app/layout.tsx). Read/write lives in
   * lib/theme.ts, not here, to keep this module focused on Auth Login.
   */
  theme_preference: "light" | "dark" | null;
}

/**
 * Signs an Owner/Admin in with their Auth Login (username + password).
 * Resolves the username to its synthetic Supabase Auth email, then
 * delegates to Supabase Auth's normal password sign-in — no custom
 * password handling, session issuance, or rate limiting here (that's the
 * whole point of ADR-0001).
 *
 * Throws `GENERIC_LOGIN_ERROR` for every failure mode (unknown username,
 * wrong password, disabled/missing account) so callers can't accidentally
 * leak which one occurred.
 *
 * `supabase` defaults to the plain, cookie-less server client, which is
 * what integration tests use (per the spec's "no mocking" testing
 * decision — this hits a real local Supabase Auth instance). The login
 * Server Action passes a cookie-backed client
 * (`createServerActionSupabaseClient`) instead, so the resulting session is
 * persisted across requests.
 *
 * Ticket 04: also enforces `is_active` (the Owner-driven "deactivate an
 * Admin account" mechanism) at this single choke point. Supabase Auth
 * itself has no concept of `is_active`, so a deactivated account's
 * password still checks out at the Auth layer; we sign the session back
 * out immediately and report the same generic error as any other login
 * failure, so a deactivated account is indistinguishable from a wrong
 * password (no confirmation to a departed Admin that their account still
 * exists, just disabled).
 */
export async function signInWithUsername(
  username: string,
  password: string,
  supabase: SupabaseClient = createServerSupabaseClient()
) {
  const email = usernameToSyntheticEmail(username);

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data.session || !data.user) {
    console.error("Supabase password sign-in failed", {
      code: error?.code ?? null,
      status: error?.status ?? null,
      message: error?.message ?? "Auth response did not include a session and user",
      hasSession: Boolean(data.session),
      hasUser: Boolean(data.user),
    });
    throw new Error(GENERIC_LOGIN_ERROR);
  }

  const profile = await getCurrentProfile(supabase);

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    throw new Error(GENERIC_LOGIN_ERROR);
  }

  return data;
}

/**
 * Reads back the signed-in Owner/Admin's own profile row (username, role,
 * Contact Phone) via the given client's session — used to render "logged
 * in as <username>" and to prove a session is authenticated, without
 * exposing anything beyond what `profiles_select_own` RLS already allows
 * the caller to see about themselves.
 *
 * Returns `null` when there is no signed-in user (not an error — callers
 * decide whether that means "redirect to /login").
 */
export async function getCurrentProfile(
  supabase: SupabaseClient
): Promise<Profile | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select(
      "id, username, display_name, role, contact_phone, must_change_password, is_active, theme_preference"
    )
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    return null;
  }

  // An inactive account may still have a valid Supabase Auth session (for
  // example, a session issued before an Owner deactivated it). Treat that
  // session as unauthenticated for every protected server operation.
  if (!(profile as Profile).is_active) {
    return null;
  }

  return profile as Profile;
}

/** Ends the current session (Auth Login logout). */
export async function signOut(supabase: SupabaseClient): Promise<void> {
  await supabase.auth.signOut();
}

/**
 * True when this profile's account must set a new password before
 * reaching any other admin panel screen (ticket 03: forced password
 * change on first login — per the spec, new Admin accounts are created
 * with a temporary password and this flag, see ticket 04). Centralized
 * here so the login redirect, the `/admin` layout gate, and tests all
 * agree on exactly one definition of "blocked."
 */
export function requiresPasswordChange(profile: Profile | null): boolean {
  return profile?.must_change_password ?? false;
}

/**
 * Completes the forced-password-change flow: sets a new Supabase Auth
 * password for the currently signed-in user (the session attached to
 * `supabase`) and clears `must_change_password` on their profile.
 *
 * `profiles` has no self-service update RLS policy — per the ticket 02
 * migration, writes to it are service-role only (ADR-0003's
 * Owner-exclusive admin-management decision, enforced at the RLS layer).
 * So the `must_change_password` clear goes through the service-role
 * client here, scoped to exactly `user.id` read from the caller's own,
 * already-authenticated session — never from client-supplied input — so
 * this can only ever clear the caller's own flag, not anyone else's.
 *
 * Throws if there's no signed-in user, or if Supabase Auth rejects the new
 * password (e.g. too short).
 */
/** Supabase Auth reports these in English; the admin panel is Thai. */
function passwordUpdateErrorMessage(code: string | undefined): string {
  if (code === "same_password") return "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน";
  if (code === "weak_password") return "รหัสผ่านคาดเดาง่ายเกินไป กรุณาตั้งรหัสผ่านที่ซับซ้อนขึ้น";
  return "ไม่สามารถอัปเดตรหัสผ่านได้ กรุณาลองใหม่อีกครั้ง";
}

export async function changePassword(
  supabase: SupabaseClient,
  newPassword: string
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const { error: updateAuthError } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateAuthError) {
    throw new Error(passwordUpdateErrorMessage(updateAuthError.code));
  }

  const admin = createServiceRoleSupabaseClient();
  const { error: updateProfileError } = await admin
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", user.id);

  if (updateProfileError) {
    throw new Error(updateProfileError.message);
  }
}

export interface UpdateOwnProfileInput {
  username: string;
  displayName: string;
  contactPhone?: string | null;
}

/**
 * Self-service profile edit: lets the currently signed-in Owner/Admin
 * change their own `username`/`contact_phone` — distinct from
 * `lib/admins.ts#updateAdminUsername`, which is Owner-only and scoped to
 * *other* Admin accounts (`role = "admin"`, never an Owner's own row).
 * This one has no role restriction (an Owner can rename themselves too)
 * but can only ever touch the caller's own row: `user.id` is read from
 * the caller's own authenticated session, never from client-supplied
 * input, same as `changePassword` above.
 *
 * Keeps `auth.users.email` (the synthetic login email, derived from
 * username) in sync via the service-role Auth admin API first — since
 * `signInWithUsername` re-derives that email from the *current* username
 * on every login, changing only `profiles.username` would permanently
 * lock the account out. The `profiles` write itself also goes through
 * the service-role client (no self-service update RLS policy — see
 * `changePassword`'s docstring), scoped to exactly the caller's own id.
 */
export async function updateOwnProfile(
  supabase: SupabaseClient,
  input: UpdateOwnProfileInput
): Promise<Profile> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const username = input.username.trim().toLowerCase();
  const displayName = input.displayName.trim();
  if (!/^[a-z0-9_-]{3,30}$/.test(username)) {
    throw new Error(
      "ชื่อผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง ความยาว 3-30 ตัวอักษร"
    );
  }
  if (!displayName || displayName.length > 100) {
    throw new Error("ชื่อที่ใช้แสดงต้องมีความยาว 1-100 ตัวอักษร");
  }

  const contactPhone = normalizeContactPhone(input.contactPhone);

  const admin = createServiceRoleSupabaseClient();
  const { data: current, error: currentError } = await admin
    .from("profiles")
    .select(
      "id, username, display_name, role, contact_phone, must_change_password, is_active, theme_preference"
    )
    .eq("id", user.id)
    .single();

  if (currentError || !current) {
    throw new Error(currentError?.message ?? "ไม่พบข้อมูลบัญชีของคุณ");
  }

  if (username !== current.username) {
    const { error: updateAuthError } = await admin.auth.admin.updateUserById(
      user.id,
      { email: usernameToSyntheticEmail(username), email_confirm: true }
    );

    if (updateAuthError) {
      throw new Error(updateAuthError.message);
    }
  }

  const { data, error } = await admin
    .from("profiles")
    .update({ username, display_name: displayName, contact_phone: contactPhone })
    .eq("id", user.id)
    .select(
      "id, username, display_name, role, contact_phone, must_change_password, is_active, theme_preference"
    )
    .single();

  if (error || !data) {
    // Compensate if the profile write failed after the Auth email already
    // changed, so login (derived from username) doesn't silently break.
    if (username !== current.username) {
      await admin.auth.admin.updateUserById(user.id, {
        email: usernameToSyntheticEmail(current.username),
        email_confirm: true,
      });
    }
    throw new Error(error?.message ?? "ไม่สามารถอัปเดตโปรไฟล์ได้");
  }

  return data as Profile;
}
