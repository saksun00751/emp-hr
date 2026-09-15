"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { signOut } from "@/lib/auth";
import { isThemePreference, setThemePreference } from "@/lib/theme";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Ends the session (Auth Login logout) and returns to the login screen. */
export async function logoutAction(): Promise<void> {
  const supabase = await createServerActionSupabaseClient();
  await signOut(supabase);
  redirect("/login");
}

export interface ThemeActionState {
  error?: string;
}

/**
 * Ticket 06: the Server Action behind the admin panel's theme toggle (see
 * components/theme-toggle.tsx) -- a thin wrapper around
 * `lib/theme.ts#setThemePreference`, no business logic here, per the
 * spec's "UI contains no business logic" testing decision.
 *
 * `revalidatePath("/", "layout")` invalidates the whole route tree
 * (including the root layout, which resolves the `<html>` element's dark
 * class from `profile.theme_preference` -- see app/layout.tsx) so the new
 * preference takes effect immediately, not just after a hard refresh.
 */
export async function setThemeAction(
  _prevState: ThemeActionState,
  formData: FormData
): Promise<ThemeActionState> {
  const preference = formData.get("preference")?.toString() ?? "";

  if (!isThemePreference(preference)) {
    return { error: "Invalid theme preference." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await setThemePreference(supabase, preference);
    revalidatePath("/", "layout");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Could not update your theme.",
    };
  }
}
