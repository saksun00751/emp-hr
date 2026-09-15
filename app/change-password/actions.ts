"use server";

import { redirect } from "next/navigation";
import {
  changePassword,
  getCurrentProfile,
  requiresPasswordChange,
} from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export interface ChangePasswordFormState {
  error?: string;
}

const MIN_PASSWORD_LENGTH = 8;

/**
 * Server Action behind the forced password-change form. Re-checks the
 * caller's own session/profile server-side (never trusts that the client
 * only reached this form because it was supposed to) before calling
 * `lib/auth.ts#changePassword`, which updates the Supabase Auth password
 * and clears `must_change_password`. On success, proceeds to the admin
 * panel — completing the ticket 03 flow.
 */
export async function changePasswordAction(
  _prevState: ChangePasswordFormState,
  formData: FormData
): Promise<ChangePasswordFormState> {
  const password = formData.get("password")?.toString() ?? "";
  const confirmPassword = formData.get("confirmPassword")?.toString() ?? "";

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  if (password !== confirmPassword) {
    return { error: "Passwords do not match." };
  }

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (!requiresPasswordChange(profile)) {
    redirect("/admin");
  }

  try {
    await changePassword(supabase, password);
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Could not update password.",
    };
  }

  // `redirect()` throws internally (NEXT_REDIRECT) — must happen outside
  // the try/catch above, or it would be swallowed as a failure.
  redirect("/admin");
}
