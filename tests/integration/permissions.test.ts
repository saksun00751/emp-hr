import { describe, expect, it } from "vitest";
import { NotOwnerError } from "@/lib/admins";
import {
  assignPermissionPreset,
  createPermissionPreset,
  getOwnGrants,
  hasPermission,
  listPermissionMatrix,
  setPermissionGrant,
  setPermissionPresetGrant,
} from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 05 integration tests: Permission matrix schema, RLS, and
 * service-layer functions. Mirrors ticket 04's testing style — calls
 * lib/permissions.ts's service-layer functions directly against a real
 * local Supabase instance, no mocking. Prerequisite: `supabase start` (or
 * `npm run supabase:start`) must be running and `.env.local` populated.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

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

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedOwnerSession() {
  const ownerUsername = uniqueUsername("owner");
  const ownerPassword = "Owner-Password-1";
  await seedOwner(ownerUsername, ownerPassword);
  return signInAs(ownerUsername, ownerPassword);
}

describe("setPermissionGrant / listPermissionMatrix", () => {
  it("lets an Owner toggle a grant on, and it's reflected in listPermissionMatrix", async () => {
    const ownerClient = await seedOwnerSession();
    const adminId = await seedAdmin(
      uniqueUsername("granted"),
      "Admin-Password-1"
    );

    const grant = await setPermissionGrant(
      ownerClient,
      adminId,
      "employees",
      "read",
      true
    );
    expect(grant.granted).toBe(true);

    const matrix = await listPermissionMatrix(ownerClient);
    expect(
      hasPermission(adminId, "employees", "read", matrix)
    ).toBe(true);
  });

  it("toggling a grant off changes what the grant-check function returns", async () => {
    const ownerClient = await seedOwnerSession();
    const adminId = await seedAdmin(
      uniqueUsername("toggled"),
      "Admin-Password-1"
    );

    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "update",
      true
    );
    let matrix = await listPermissionMatrix(ownerClient);
    expect(hasPermission(adminId, "website_content", "update", matrix)).toBe(
      true
    );

    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "update",
      false
    );
    matrix = await listPermissionMatrix(ownerClient);
    expect(hasPermission(adminId, "website_content", "update", matrix)).toBe(
      false
    );
  });

  it("a freshly created Admin with no grants shows as all-false, not an error", async () => {
    const ownerClient = await seedOwnerSession();
    const adminId = await seedAdmin(
      uniqueUsername("fresh"),
      "Admin-Password-1"
    );

    const matrix = await listPermissionMatrix(ownerClient);
    for (const resource of [
      "employees",
      "website_content",
      "company_settings",
    ] as const) {
      for (const action of [
        "create",
        "read",
        "update",
        "delete",
      ] as const) {
        expect(hasPermission(adminId, resource, action, matrix)).toBe(false);
      }
    }
  });

  it("rejects an Admin-role session calling setPermissionGrant/listPermissionMatrix directly, and RLS blocks the underlying queries too", async () => {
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

    // Application-level gate: requireOwner() throws before any query runs.
    await expect(
      setPermissionGrant(
        attackerClient,
        victimId,
        "employees",
        "update",
        true
      )
    ).rejects.toThrow(NotOwnerError);
    await expect(listPermissionMatrix(attackerClient)).rejects.toThrow(
      NotOwnerError
    );

    // RLS gate: bypassing lib/permissions.ts entirely and issuing the raw
    // upsert/select this Admin's own authenticated client would need to
    // perform, the permission_grants_owner_* policies deny it.
    const { data: insertData } = await attackerClient
      .from("permission_grants")
      .insert({
        admin_id: victimId,
        resource: "employees",
        action: "update",
        granted: true,
      })
      .select();
    expect(insertData ?? []).toHaveLength(0);

    const { data: selectData } = await attackerClient
      .from("permission_grants")
      .select("*");
    expect(selectData ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: check } = await serviceRole
      .from("permission_grants")
      .select("*")
      .eq("admin_id", victimId)
      .eq("resource", "employees")
      .eq("action", "update")
      .maybeSingle();
    expect(check).toBeNull();
  });

  it("rejects creating a permission_grants row for an Owner (admin_id must be a role = admin profile)", async () => {
    const ownerClient = await seedOwnerSession();
    const otherOwnerUsername = uniqueUsername("otherowner");
    const otherOwnerId = await seedOwner(
      otherOwnerUsername,
      "Other-Owner-Password-1"
    );

    // Direct RLS check with the (real) Owner's own client, bypassing
    // lib/permissions.ts's own validation entirely — the WITH CHECK
    // clause's `role = 'admin'` requirement is what actually blocks this.
    const { data } = await ownerClient
      .from("permission_grants")
      .insert({
        admin_id: otherOwnerId,
        resource: "employees",
        action: "read",
        granted: true,
      })
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: check } = await serviceRole
      .from("permission_grants")
      .select("*")
      .eq("admin_id", otherOwnerId)
      .maybeSingle();
    expect(check).toBeNull();
  });
});

describe("Permission Presets", () => {
  it("assigns a reusable preset and propagates later preset changes", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("preset-admin");
    const adminId = await seedAdmin(adminUsername, "Admin-Password-1");
    const preset = await createPermissionPreset(ownerClient, uniqueUsername("ฝ่ายทดสอบ"), "ชุดสิทธิ์สำหรับ integration test");

    await setPermissionPresetGrant(ownerClient, preset.id, "employees", "read", true);
    await assignPermissionPreset(ownerClient, adminId, preset.id);

    const adminClient = await signInAs(adminUsername, "Admin-Password-1");
    let grants = await getOwnGrants(adminClient);
    expect(hasPermission(adminId, "employees", "read", grants)).toBe(true);
    expect(hasPermission(adminId, "employees", "delete", grants)).toBe(false);

    await setPermissionPresetGrant(ownerClient, preset.id, "employees", "delete", true);
    grants = await getOwnGrants(adminClient);
    expect(hasPermission(adminId, "employees", "delete", grants)).toBe(true);
  });
});

describe("getOwnGrants", () => {
  it("lets a signed-in Admin read their own grants, and only their own", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("selfread-admin");
    const adminPassword = "Self-Read-Admin-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    const otherAdminId = await seedAdmin(
      uniqueUsername("selfread-other"),
      "Self-Read-Other-1"
    );

    await setPermissionGrant(ownerClient, adminId, "employees", "read", true);
    await setPermissionGrant(
      ownerClient,
      otherAdminId,
      "employees",
      "read",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);
    const ownGrants = await getOwnGrants(adminClient);

    expect(ownGrants).toHaveLength(1);
    expect(ownGrants[0]).toMatchObject({
      admin_id: adminId,
      resource: "employees",
      action: "read",
      granted: true,
    });
  });

  it("an Owner calling getOwnGrants sees every row (permissive RLS policies OR together, and permission_grants_owner_select already grants full read)", async () => {
    const ownerClient = await seedOwnerSession();
    const adminId = await seedAdmin(
      uniqueUsername("selfread-owner-check"),
      "Self-Read-Owner-Check-1"
    );
    await setPermissionGrant(ownerClient, adminId, "employees", "read", true);

    const ownGrants = await getOwnGrants(ownerClient);

    // Not filtered down to "rows where admin_id = this Owner's id" (Owners
    // have none) — the pre-existing owner_select policy is broader and
    // simply wins, which is fine: an Owner is never the caller this
    // function exists for (canPerform short-circuits Owners before ever
    // needing their own grants), this just documents the actual RLS
    // interaction rather than asserting a stronger guarantee that isn't
    // there.
    expect(
      ownGrants.some((g) => g.admin_id === adminId && g.resource === "employees")
    ).toBe(true);
  });
});
