import { describe, expect, it } from "vitest";
import {
  getCompanySettings,
  getDisabledAppMenus,
  updateDisabledAppMenus,
  PermissionDeniedError,
  updateCompanySettings,
} from "@/lib/company-settings";
import { setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 10 integration tests: Company Settings schema, RLS, and
 * service-layer functions. Mirrors tickets 04/05's testing style — calls
 * `lib/company-settings.ts`'s service-layer functions directly against a
 * real local Supabase instance, no mocking. Prerequisite: `supabase start`
 * (or `npm run supabase:start`) must be running and `.env.local` populated.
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

/** Reads the singleton row directly via the service-role client (bypassing RLS), for assertions that a denied write left the row unchanged. */
async function readSettingsAsServiceRole() {
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("company_settings")
    .select("*")
    .eq("id", 1)
    .single();

  if (error) {
    throw error;
  }

  return data;
}

describe("getCompanySettings / updateCompanySettings", () => {
  it("lets an Owner read the singleton settings", async () => {
    const ownerClient = await seedOwnerSession();

    const settings = await getCompanySettings(ownerClient);

    expect(settings.id).toBe(1);
    expect(typeof settings.company_name).toBe("string");
  });

  it("an Admin granted company_settings:update can change branding and it persists", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("settings-updater");
    const adminPassword = "Settings-Updater-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);

    await setPermissionGrant(
      ownerClient,
      adminId,
      "company_settings",
      "read",
      true
    );
    await setPermissionGrant(
      ownerClient,
      adminId,
      "company_settings",
      "update",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);

    const updated = await updateCompanySettings(adminClient, {
      companyName: "Acme Rebrand",
      logoUrl: "https://example.com/logo.png",
      themePrimaryColor: "#123456",
      themeSecondaryColor: "#abcdef",
    });

    expect(updated.company_name).toBe("Acme Rebrand");
    expect(updated.logo_url).toBe("https://example.com/logo.png");
    expect(updated.theme_primary_color).toBe("#123456");
    expect(updated.theme_secondary_color).toBe("#abcdef");

    // Persisted, not just returned in-memory — re-read via the Owner's
    // client to confirm the write actually landed in the database.
    const reread = await getCompanySettings(ownerClient);
    expect(reread.company_name).toBe("Acme Rebrand");
    expect(reread.theme_primary_color).toBe("#123456");
  });

  it("an Admin granted ONLY company_settings:update (no read) can still update — Postgres RLS requires SELECT-policy visibility for UPDATE's RETURNING, so this proves the service-role write path (see lib/company-settings.ts's docstring) actually routes around it", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("update-only-settings");
    const adminPassword = "Update-Only-Settings-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);

    await setPermissionGrant(
      ownerClient,
      adminId,
      "company_settings",
      "update",
      true
    );
    // Deliberately no `read` grant.

    const adminClient = await signInAs(adminUsername, adminPassword);

    const updated = await updateCompanySettings(adminClient, {
      companyName: "Update-Only Co",
    });
    expect(updated.company_name).toBe("Update-Only Co");

    const reread = await getCompanySettings(ownerClient);
    expect(reread.company_name).toBe("Update-Only Co");
  });

  it("an Admin without company_settings:update is denied at the service layer and via RLS; settings are unchanged", async () => {
    const ownerClient = await seedOwnerSession();

    // Baseline: an Owner sets a known value first, so we can prove the
    // denied Admin's attempted write below didn't change it.
    await updateCompanySettings(ownerClient, {
      companyName: "Baseline Co",
      themePrimaryColor: "#000000",
      themeSecondaryColor: "#ffffff",
    });
    const before = await readSettingsAsServiceRole();

    const attackerUsername = uniqueUsername("settings-attacker");
    const attackerPassword = "Settings-Attacker-1";
    await seedAdmin(attackerUsername, attackerPassword);
    // No grants at all for this Admin.
    const attackerClient = await signInAs(attackerUsername, attackerPassword);

    // Application-level gate: PermissionDeniedError thrown before any
    // mutating query runs.
    await expect(
      updateCompanySettings(attackerClient, { companyName: "Hijacked" })
    ).rejects.toThrow(PermissionDeniedError);
    await expect(getCompanySettings(attackerClient)).rejects.toThrow(
      PermissionDeniedError
    );

    // RLS gate: bypassing lib/company-settings.ts entirely and issuing the
    // raw update this Admin's own authenticated client would need to
    // perform, company_settings_update denies it (zero rows affected).
    const { data: updateData } = await attackerClient
      .from("company_settings")
      .update({ company_name: "Direct Hijack" })
      .eq("id", 1)
      .select();
    expect(updateData ?? []).toHaveLength(0);

    const { data: selectData } = await attackerClient
      .from("company_settings")
      .select("*");
    expect(selectData ?? []).toHaveLength(0);

    const after = await readSettingsAsServiceRole();
    expect(after.company_name).toBe(before.company_name);
    expect(after.theme_primary_color).toBe(before.theme_primary_color);
  });

  it("an Admin granted only company_settings:read can view but not update", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("settings-reader");
    const adminPassword = "Settings-Reader-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);

    await setPermissionGrant(
      ownerClient,
      adminId,
      "company_settings",
      "read",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);

    const settings = await getCompanySettings(adminClient);
    expect(settings.id).toBe(1);

    await expect(
      updateCompanySettings(adminClient, { companyName: "Should Fail" })
    ).rejects.toThrow(PermissionDeniedError);

    const { data: updateData } = await adminClient
      .from("company_settings")
      .update({ company_name: "Should Fail Direct" })
      .eq("id", 1)
      .select();
    expect(updateData ?? []).toHaveLength(0);
  });

  it("resource independence: an Admin granted website_content permissions but not company_settings permissions cannot view or edit Company Settings", async () => {
    const ownerClient = await seedOwnerSession();
    const adminUsername = uniqueUsername("website-only");
    const adminPassword = "Website-Only-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);

    // Full website_content grants, but nothing for company_settings.
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "read",
      true
    );
    await setPermissionGrant(
      ownerClient,
      adminId,
      "website_content",
      "update",
      true
    );

    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(getCompanySettings(adminClient)).rejects.toThrow(
      PermissionDeniedError
    );
    await expect(
      updateCompanySettings(adminClient, { companyName: "Should Fail" })
    ).rejects.toThrow(PermissionDeniedError);

    const { data: selectData } = await adminClient
      .from("company_settings")
      .select("*");
    expect(selectData ?? []).toHaveLength(0);
  });
});

describe("employee app menus", () => {
  it("stores the switched-off menus and reads them back", async () => {
    const owner = await seedOwnerSession();
    try {
      await updateDisabledAppMenus(owner, ["fuel", "leave"]);
      expect(await getDisabledAppMenus(owner)).toEqual(["fuel", "leave"]);
    } finally {
      await updateDisabledAppMenus(owner, []);
    }
  });

  it("denies an Admin without company_settings:update", async () => {
    const username = uniqueUsername("admin");
    await seedAdmin(username, "Admin-Password-1");
    const admin = await signInAs(username, "Admin-Password-1");
    await expect(updateDisabledAppMenus(admin, ["leave"])).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
