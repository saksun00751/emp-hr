import { describe, expect, it } from "vitest";
import { getCurrentProfile, usernameToSyntheticEmail } from "@/lib/auth";
import { setThemePreference } from "@/lib/theme";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 06 integration tests: `lib/theme.ts#setThemePreference` against a
 * real local Supabase instance (no mocking, per the spec's Testing
 * Decisions). Mirrors ticket 03's `tests/integration/change-password.test.ts`
 * style, since `setThemePreference` follows the exact same
 * "service-role write scoped to the caller's own session" pattern as
 * `lib/auth.ts#changePassword`. Prerequisite: `supabase start` must be
 * running and `.env.local` populated (see README.md).
 */
async function seedAdmin(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);

  const { data: userData, error: createUserError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });

  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Auth user");
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "admin",
  });

  if (profileError) {
    throw profileError;
  }

  return userData.user.id;
}

async function signIn(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: usernameToSyntheticEmail(username),
    password,
  });

  if (error) {
    throw error;
  }

  return supabase;
}

describe("setThemePreference", () => {
  it("defaults to no preference (null) for a freshly seeded account", async () => {
    const username = `theme-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedAdmin(username, password);

    const supabase = await signIn(username, password);
    const profile = await getCurrentProfile(supabase);

    expect(profile?.theme_preference).toBeNull();
  });

  it("persists the caller's own preference, readable back via getCurrentProfile", async () => {
    const username = `theme-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedAdmin(username, password);

    const supabase = await signIn(username, password);
    await setThemePreference(supabase, "dark");

    const profile = await getCurrentProfile(supabase);
    expect(profile?.theme_preference).toBe("dark");

    await setThemePreference(supabase, "light");
    const updated = await getCurrentProfile(supabase);
    expect(updated?.theme_preference).toBe("light");
  });

  it("keeps two accounts' preferences independent", async () => {
    const usernameA = `theme-a-${crypto.randomUUID().slice(0, 8)}`;
    const usernameB = `theme-b-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedAdmin(usernameA, password);
    await seedAdmin(usernameB, password);

    const supabaseA = await signIn(usernameA, password);
    const supabaseB = await signIn(usernameB, password);

    await setThemePreference(supabaseA, "dark");
    await setThemePreference(supabaseB, "light");

    const profileA = await getCurrentProfile(supabaseA);
    const profileB = await getCurrentProfile(supabaseB);

    expect(profileA?.theme_preference).toBe("dark");
    expect(profileB?.theme_preference).toBe("light");
  });

  it("throws when there is no signed-in user", async () => {
    const supabase = createServerSupabaseClient();

    await expect(setThemePreference(supabase, "dark")).rejects.toThrow(
      "ยังไม่ได้เข้าสู่ระบบ"
    );
  });
});
