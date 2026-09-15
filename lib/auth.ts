import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "./supabase/server";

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
export const GENERIC_LOGIN_ERROR = "Incorrect username or password.";

export interface Profile {
  id: string;
  username: string;
  role: "owner" | "admin";
  contact_email: string | null;
  must_change_password: boolean;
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
    throw new Error(GENERIC_LOGIN_ERROR);
  }

  return data;
}

/**
 * Reads back the signed-in Owner/Admin's own profile row (username, role,
 * Contact Email) via the given client's session — used to render "logged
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
    .select("id, username, role, contact_email, must_change_password")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    return null;
  }

  return profile as Profile;
}

/** Ends the current session (Auth Login logout). */
export async function signOut(supabase: SupabaseClient): Promise<void> {
  await supabase.auth.signOut();
}
