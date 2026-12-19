import { describe, expect, it } from "vitest";
import {
  GENERIC_LOGIN_ERROR,
  getCurrentProfile,
  signInWithUsername,
  updateOwnProfile,
  usernameToSyntheticEmail,
} from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 02 integration tests: calls `lib/auth.ts`'s service-layer
 * functions directly against a real local Supabase instance (no mocking,
 * per the spec's Testing Decisions). Prerequisite: `supabase start` must be
 * running and `.env.local` populated (see README.md).
 *
 * Each test seeds its own Owner account (via the service-role client,
 * mirroring what `scripts/seed-owner.mjs` does) with a unique username, so
 * tests don't collide with each other or with a developer's local seed.
 */
async function seedOwner(username: string, password: string) {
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
    role: "owner",
  });

  if (profileError) {
    throw profileError;
  }

  return userData.user.id;
}

describe("signInWithUsername", () => {
  it("logs a seeded Owner in and returns a valid session", async () => {
    const username = `owner-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedOwner(username, password);

    const supabase = createServerSupabaseClient();
    const result = await signInWithUsername(username, password, supabase);

    expect(result.session).not.toBeNull();
    expect(result.session?.access_token).toEqual(expect.any(String));
    expect(result.user?.email).toBe(usernameToSyntheticEmail(username));

    // Proves the session is actually usable: the caller can now read their
    // own profile back through the same (now-authenticated) client.
    const profile = await getCurrentProfile(supabase);
    expect(profile?.username).toBe(username);
    expect(profile?.role).toBe("owner");
  });

  it("lets an Owner edit a display name without changing the login username", async () => {
    const username = `owner-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedOwner(username, password);
    const supabase = createServerSupabaseClient();
    await signInWithUsername(username, password, supabase);

    const updated = await updateOwnProfile(supabase, {
      username,
      displayName: "สมชาย เจ้าของระบบ",
      contactPhone: null,
    });

    expect(updated.display_name).toBe("สมชาย เจ้าของระบบ");
    expect(updated.username).toBe(username);
    const nextLogin = await signInWithUsername(username, password, createServerSupabaseClient());
    expect(nextLogin.session).not.toBeNull();
  });

  it("rejects the correct username with the wrong password, with the generic message", async () => {
    const username = `owner-${crypto.randomUUID().slice(0, 8)}`;
    await seedOwner(username, "Correct-Horse-Battery-1");

    const supabase = createServerSupabaseClient();

    await expect(
      signInWithUsername(username, "totally-wrong-password", supabase)
    ).rejects.toThrow(GENERIC_LOGIN_ERROR);
  });

  it("rejects an unknown username with the same generic message (no enumeration)", async () => {
    const supabase = createServerSupabaseClient();

    await expect(
      signInWithUsername(
        `no-such-user-${crypto.randomUUID().slice(0, 8)}`,
        "whatever-password",
        supabase
      )
    ).rejects.toThrow(GENERIC_LOGIN_ERROR);
  });
});
