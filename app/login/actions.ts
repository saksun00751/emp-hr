"use server";

import { redirect } from "next/navigation";
import {
  GENERIC_LOGIN_ERROR,
  getCurrentProfile,
  type Profile,
  requiresPasswordChange,
  signInWithUsername,
} from "@/lib/auth";
import { safeNextPath } from "@/lib/telegram-link";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface LoginFormState {
  error?: string;
}

/**
 * Server Action behind the login form. Resolves username -> synthetic
 * email and signs in via `lib/auth.ts` (ADR-0001), using the cookie-backed
 * Supabase client so a successful sign-in's session persists across
 * requests. Redirects to the admin panel shell on success.
 *
 * Any failure — unknown username, wrong password, empty fields — surfaces
 * the same generic message, never leaking which case occurred.
 */
export async function loginAction(
  _prevState: LoginFormState,
  formData: FormData
): Promise<LoginFormState> {
  const username = formData.get("username")?.toString().trim() ?? "";
  const password = formData.get("password")?.toString() ?? "";

  if (!username || !password) {
    return { error: GENERIC_LOGIN_ERROR };
  }

  const supabase = await createServerActionSupabaseClient();

  let profile: Profile | null = null;
  try {
    await signInWithUsername(username, password, supabase);
    profile = await getCurrentProfile(supabase);
  } catch (error) {
    // Keep the browser response deliberately generic, but retain enough
    // server-side context to diagnose deployment and upstream Auth failures.
    // Never log the submitted username or password.
    console.error("Back-office login failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Unknown login error",
    });
    return { error: GENERIC_LOGIN_ERROR };
  }

  // `redirect()` throws internally (NEXT_REDIRECT) — must happen outside
  // the try/catch above, or it would be swallowed as a login failure.
  // Ticket 03: an account with `must_change_password = true` (e.g. a
  // freshly created Admin with a temporary password) goes straight to the
  // forced password-change screen instead of the admin panel shell.
  redirect(
    requiresPasswordChange(profile) ? "/change-password" : safeNextPath(formData.get("next")?.toString()) ?? "/admin"
  );
}
