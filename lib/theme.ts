import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentProfile } from "./auth";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Ticket 06: dark/light theme toggle in the admin panel (spec user stories
 * 30-31, CONTEXT.md's Theming decision). Personal preference, per-account,
 * deliberately NOT gated by the permission matrix -- any signed-in Owner
 * or Admin may set their own preference, unlike Employees/Website
 * Content/Company Settings which all check `lib/permissions.ts` first.
 *
 * Persisted on `profiles.theme_preference` (migration
 * 20260915070000_add_theme_preference_to_profiles.sql) rather than a
 * cookie/localStorage, so it follows the account across devices/browsers
 * and survives a logout/login cycle -- see that migration's docstring for
 * the full reasoning.
 */

export const THEME_PREFERENCES = ["light", "dark"] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function isThemePreference(value: string): value is ThemePreference {
  return (THEME_PREFERENCES as readonly string[]).includes(value);
}

/**
 * Sets the currently signed-in Owner/Admin's own theme preference.
 *
 * `profiles` has no self-service update RLS policy for `authenticated`
 * (ADR-0003: writes are service-role only) -- mirrors
 * `lib/auth.ts#changePassword`'s existing pattern for a signed-in user
 * self-editing their own row: the write goes through the service-role
 * client, scoped to exactly `profile.id` read back from the caller's own,
 * already-authenticated session (never from client-supplied input), so
 * this can only ever set the caller's own preference, never anyone
 * else's.
 *
 * Throws if there's no signed-in user.
 */
export async function setThemePreference(
  supabase: SupabaseClient,
  preference: ThemePreference
): Promise<void> {
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const admin = createServiceRoleSupabaseClient();
  const { error } = await admin
    .from("profiles")
    .update({ theme_preference: preference })
    .eq("id", profile.id);

  if (error) {
    throw new Error(error.message);
  }
}
