import { describe, expect, it } from "vitest";
import {
  changePassword,
  getCurrentProfile,
  requiresPasswordChange,
  signInWithUsername,
  usernameToSyntheticEmail,
} from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 03 integration tests: forced password change on first login.
 * Mirrors ticket 02's testing style (`tests/integration/auth.test.ts`) —
 * calls `lib/auth.ts`'s service-layer functions directly against a real
 * local Supabase instance, no mocking. Prerequisite: `supabase start`
 * must be running and `.env.local` populated (see README.md).
 *
 * There's no Admin-account-creation UI yet (that's ticket 04, which will
 * actually set `must_change_password = true` for new accounts in
 * practice); per this ticket's own scope note, tests seed the flag
 * directly via the service-role client instead.
 */
async function seedAdmin(
  username: string,
  password: string,
  mustChangePassword: boolean
) {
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
    must_change_password: mustChangePassword,
  });

  if (profileError) {
    throw profileError;
  }

  return userData.user.id;
}

describe("forced password change", () => {
  it("blocks the account until the password is changed, then proceeds normally", async () => {
    const username = `admin-${crypto.randomUUID().slice(0, 8)}`;
    const tempPassword = "Temp-Password-1";
    await seedAdmin(username, tempPassword, true);

    const supabase = createServerSupabaseClient();
    await signInWithUsername(username, tempPassword, supabase);

    // "Blocked from a protected action": `requiresPasswordChange` is the
    // same check the /admin layout uses to gate every admin route, so
    // asserting it here directly exercises the enforcement point.
    let profile = await getCurrentProfile(supabase);
    expect(profile).not.toBeNull();
    expect(requiresPasswordChange(profile)).toBe(true);

    const newPassword = "Brand-New-Password-1";
    await changePassword(supabase, newPassword);

    // The flag is cleared in the database...
    profile = await getCurrentProfile(supabase);
    expect(profile?.must_change_password).toBe(false);
    expect(requiresPasswordChange(profile)).toBe(false);

    // ...and the new password is now the account's real Auth Login
    // password: the old temporary one no longer works, the new one does.
    await supabase.auth.signOut();

    await expect(
      signInWithUsername(username, tempPassword, supabase)
    ).rejects.toThrow();

    const result = await signInWithUsername(username, newPassword, supabase);
    expect(result.session).not.toBeNull();

    profile = await getCurrentProfile(supabase);
    expect(requiresPasswordChange(profile)).toBe(false);
  });

  it("does not require a password change for an account without the flag", async () => {
    const username = `admin-${crypto.randomUUID().slice(0, 8)}`;
    const password = "Correct-Horse-Battery-1";
    await seedAdmin(username, password, false);

    const supabase = createServerSupabaseClient();
    await signInWithUsername(username, password, supabase);

    const profile = await getCurrentProfile(supabase);
    expect(requiresPasswordChange(profile)).toBe(false);
  });

  it("rejects changePassword when there is no signed-in user", async () => {
    const supabase = createServerSupabaseClient();

    await expect(changePassword(supabase, "Some-New-Password-1")).rejects.toThrow();
  });
});
