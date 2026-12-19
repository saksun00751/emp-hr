import { describe, expect, it } from "vitest";
import {
  createAdmin,
  deleteAdmin,
  listAdmins,
  listOwners,
  NotOwnerError,
  resetAdminPassword,
  setAdminActive,
  updateAdminContactPhone,
  updateAdminUsername,
} from "@/lib/admins";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 04 integration tests: Owner manages Admin accounts. Mirrors
 * tickets 02/03's testing style — calls `lib/admins.ts`'s service-layer
 * functions directly against a real local Supabase instance, no mocking.
 * Prerequisite: `supabase start` (or `npm run supabase:start`) must be
 * running and `.env.local` populated (see README.md).
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

/** Seeds an Owner directly via the service-role client (as scripts/seed-owner.mjs does). */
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
    throw createUserError ?? new Error("Failed to create test Owner");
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

/** Seeds an Admin directly via the service-role client (as tests/integration/change-password.test.ts does). */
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
    throw createUserError ?? new Error("Failed to create test Admin");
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

/** Signs a seeded account in and returns its authenticated (RLS-subject) client. */
async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

describe("createAdmin", () => {
  it("lets an Owner create another Owner", async () => {
    const ownerUsername = uniqueUsername("owner");
    await seedOwner(ownerUsername, "owner-password-1");
    const ownerClient = createServerSupabaseClient();
    await signInWithUsername(ownerUsername, "owner-password-1", ownerClient);

    const { id } = await createAdmin(ownerClient, { role: "owner", username: uniqueUsername("owner2") });

    const created = (await listOwners(ownerClient)).find((owner) => owner.id === id);
    expect(created?.must_change_password).toBe(true);
    expect((await listAdmins(ownerClient)).some((admin) => admin.id === id)).toBe(false);
  });

  it("stores the Contact Phone as bare digits, and rejects an invalid one", async () => {
    const ownerUsername = uniqueUsername("owner");
    await seedOwner(ownerUsername, "owner-password-1");
    const ownerClient = createServerSupabaseClient();
    await signInWithUsername(ownerUsername, "owner-password-1", ownerClient);

    const { id } = await createAdmin(ownerClient, {
      username: uniqueUsername("phone"),
      contactPhone: "081-234-5678",
    });
    const created = (await listAdmins(ownerClient)).find((admin) => admin.id === id);
    expect(created?.contact_phone).toBe("0812345678");

    await expect(
      createAdmin(ownerClient, { username: uniqueUsername("phone"), contactPhone: "123" })
    ).rejects.toThrow("10 หลัก");

    expect((await updateAdminContactPhone(ownerClient, id, "089 999 9999")).contact_phone).toBe("0899999999");
    expect((await updateAdminContactPhone(ownerClient, id, "")).contact_phone).toBeNull();
  });

  it("lets an Owner create a new Admin with a temporary password requiring a change", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const newAdminUsername = uniqueUsername("newadmin");
    const result = await createAdmin(ownerClient, {
      username: newAdminUsername,
    });

    expect(result.username).toBe(newAdminUsername);
    expect(result.temporaryPassword.length).toBeGreaterThan(0);

    // The newly created Admin can log in with the temporary password and
    // is flagged to change it immediately (ticket 03's flow).
    const newAdminClient = createServerSupabaseClient();
    const signInResult = await signInWithUsername(
      newAdminUsername,
      result.temporaryPassword,
      newAdminClient
    );
    expect(signInResult.session).not.toBeNull();

    const {
      data: { user },
    } = await newAdminClient.auth.getUser();
    const { data: profile } = await newAdminClient
      .from("profiles")
      .select("must_change_password, role")
      .eq("id", user!.id)
      .single();
    expect(profile?.must_change_password).toBe(true);
    expect(profile?.role).toBe("admin");
  });

  it("appears in the Owner's admin list", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const newAdminUsername = uniqueUsername("listedadmin");
    await createAdmin(ownerClient, { username: newAdminUsername });

    const admins = await listAdmins(ownerClient);
    expect(admins.some((a) => a.username === newAdminUsername)).toBe(true);
  });

  it("rejects an Admin-role session calling createAdmin directly, and RLS blocks the underlying insert", async () => {
    const adminUsername = uniqueUsername("plainadmin");
    const adminPassword = "Admin-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    // Application-level gate: requireOwner() throws before any query runs.
    await expect(
      createAdmin(adminClient, { username: uniqueUsername("shouldnotexist") })
    ).rejects.toThrow(NotOwnerError);

    // RLS gate: even bypassing lib/admins.ts entirely and issuing the raw
    // insert this Admin's own authenticated client would need to perform,
    // the profiles_owner_insert_admin policy denies it (the row is never
    // created — no error is thrown by PostgREST for RLS-filtered writes,
    // but no row comes back and nothing is persisted).
    const bogusId = crypto.randomUUID();
    const { data, error } = await adminClient.from("profiles").insert({
      id: bogusId,
      username: uniqueUsername("rls-bypass-attempt"),
      role: "admin",
    });
    // Either an explicit RLS error, or a silent no-op depending on
    // PostgREST's response mode -- assert the row was never persisted,
    // which is the property that actually matters.
    void data;
    void error;

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: check } = await serviceRole
      .from("profiles")
      .select("id")
      .eq("id", bogusId)
      .maybeSingle();
    expect(check).toBeNull();
  });
});

describe("updateAdminUsername", () => {
  it("lets an Owner rename an Admin, and the Admin can log in with the new username", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminPassword = "Admin-Password-1";
    const originalUsername = uniqueUsername("renameme");
    const adminId = await seedAdmin(originalUsername, adminPassword);

    const renamedUsername = uniqueUsername("renamed");
    const updated = await updateAdminUsername(
      ownerClient,
      adminId,
      renamedUsername
    );
    expect(updated.username).toBe(renamedUsername);

    const result = await signInWithUsername(
      renamedUsername,
      adminPassword,
      createServerSupabaseClient()
    );
    expect(result.session).not.toBeNull();
  });

  it("rejects an Admin-role session renaming another Admin, both in code and via RLS", async () => {
    const attackerUsername = uniqueUsername("attacker");
    const attackerPassword = "Attacker-Password-1";
    await seedAdmin(attackerUsername, attackerPassword);
    const attackerClient = await signInAs(attackerUsername, attackerPassword);

    const victimUsername = uniqueUsername("victim");
    const victimId = await seedAdmin(victimUsername, "Victim-Password-1");

    await expect(
      updateAdminUsername(attackerClient, victimId, uniqueUsername("hijacked"))
    ).rejects.toThrow(NotOwnerError);

    // Direct RLS check, bypassing lib/admins.ts.
    const { data } = await attackerClient
      .from("profiles")
      .update({ username: uniqueUsername("hijacked-direct") })
      .eq("id", victimId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: victimProfile } = await serviceRole
      .from("profiles")
      .select("username")
      .eq("id", victimId)
      .single();
    expect(victimProfile?.username).toBe(victimUsername);
  });
});

describe("resetAdminPassword", () => {
  it("sets a new temporary password and re-flags must_change_password", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("resetme");
    const adminId = await seedAdmin(adminUsername, "Original-Password-1");

    // Clear the flag first (simulating an Admin who already changed their
    // password once) so we can prove the reset sets it back to true.
    const serviceRole = createServiceRoleSupabaseClient();
    await serviceRole
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", adminId);

    const { temporaryPassword } = await resetAdminPassword(
      ownerClient,
      adminId
    );

    const result = await signInWithUsername(
      adminUsername,
      temporaryPassword,
      createServerSupabaseClient()
    );
    expect(result.session).not.toBeNull();

    const { data: profile } = await serviceRole
      .from("profiles")
      .select("must_change_password")
      .eq("id", adminId)
      .single();
    expect(profile?.must_change_password).toBe(true);

    // The old password no longer works.
    await expect(
      signInWithUsername(
        adminUsername,
        "Original-Password-1",
        createServerSupabaseClient()
      )
    ).rejects.toThrow();
  });

  it("rejects an Admin-role session resetting another Admin's password", async () => {
    const attackerUsername = uniqueUsername("attacker");
    await seedAdmin(attackerUsername, "Attacker-Password-1");
    const attackerClient = await signInAs(
      attackerUsername,
      "Attacker-Password-1"
    );

    const victimId = await seedAdmin(
      uniqueUsername("victim"),
      "Victim-Password-1"
    );

    await expect(
      resetAdminPassword(attackerClient, victimId)
    ).rejects.toThrow(NotOwnerError);
  });
});

describe("setAdminActive", () => {
  it("lets an Owner deactivate an Admin, blocking their next login", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("deactivateme");
    const adminPassword = "Admin-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);

    // Can log in while active.
    await signInWithUsername(
      adminUsername,
      adminPassword,
      createServerSupabaseClient()
    );

    const deactivated = await setAdminActive(ownerClient, adminId, false);
    expect(deactivated.is_active).toBe(false);

    // Correct credentials, but the account is deactivated: rejected with
    // the same generic error as any other login failure.
    await expect(
      signInWithUsername(
        adminUsername,
        adminPassword,
        createServerSupabaseClient()
      )
    ).rejects.toThrow();

    const reactivated = await setAdminActive(ownerClient, adminId, true);
    expect(reactivated.is_active).toBe(true);

    const result = await signInWithUsername(
      adminUsername,
      adminPassword,
      createServerSupabaseClient()
    );
    expect(result.session).not.toBeNull();
  });

  it("rejects an Admin-role session deactivating another Admin, both in code and via RLS", async () => {
    const attackerUsername = uniqueUsername("attacker");
    await seedAdmin(attackerUsername, "Attacker-Password-1");
    const attackerClient = await signInAs(
      attackerUsername,
      "Attacker-Password-1"
    );

    const victimId = await seedAdmin(
      uniqueUsername("victim"),
      "Victim-Password-1"
    );

    await expect(
      setAdminActive(attackerClient, victimId, false)
    ).rejects.toThrow(NotOwnerError);

    const { data } = await attackerClient
      .from("profiles")
      .update({ is_active: false })
      .eq("id", victimId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: victimProfile } = await serviceRole
      .from("profiles")
      .select("is_active")
      .eq("id", victimId)
      .single();
    expect(victimProfile?.is_active).toBe(true);
  });
});

describe("deleteAdmin", () => {
  it("lets an Owner permanently delete an Admin account", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("deleteme");
    const adminId = await seedAdmin(adminUsername, "Admin-Password-1");

    await deleteAdmin(ownerClient, adminId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: profile } = await serviceRole
      .from("profiles")
      .select("id")
      .eq("id", adminId)
      .maybeSingle();
    expect(profile).toBeNull();

    await expect(
      signInWithUsername(
        adminUsername,
        "Admin-Password-1",
        createServerSupabaseClient()
      )
    ).rejects.toThrow();
  });

  it("rejects an Admin-role session deleting another Admin, both in code and via RLS", async () => {
    const attackerUsername = uniqueUsername("attacker");
    await seedAdmin(attackerUsername, "Attacker-Password-1");
    const attackerClient = await signInAs(
      attackerUsername,
      "Attacker-Password-1"
    );

    const victimId = await seedAdmin(
      uniqueUsername("victim"),
      "Victim-Password-1"
    );

    await expect(deleteAdmin(attackerClient, victimId)).rejects.toThrow(
      NotOwnerError
    );

    const { data } = await attackerClient
      .from("profiles")
      .delete()
      .eq("id", victimId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: victimProfile } = await serviceRole
      .from("profiles")
      .select("id")
      .eq("id", victimId)
      .maybeSingle();
    expect(victimProfile).not.toBeNull();
  });
});

describe("listAdmins", () => {
  it("rejects an Admin-role session, and RLS limits a direct select to only their own row", async () => {
    const attackerUsername = uniqueUsername("attacker");
    await seedAdmin(attackerUsername, "Attacker-Password-1");
    const attackerClient = await signInAs(
      attackerUsername,
      "Attacker-Password-1"
    );

    await seedAdmin(uniqueUsername("other"), "Other-Password-1");

    await expect(listAdmins(attackerClient)).rejects.toThrow(NotOwnerError);

    // Direct RLS check: this Admin's own client can only ever see its own
    // row (profiles_select_own), never the other Admin's, since it does
    // not satisfy profiles_owner_select_all.
    const { data } = await attackerClient.from("profiles").select("username");
    expect(data).toHaveLength(1);
    expect(data?.[0]?.username).toBe(attackerUsername);
  });
});
