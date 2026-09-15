import { describe, expect, it } from "vitest";
import { getOwnLinkedEmployee } from "@/lib/employees";
import { setAdminEmployeeLink } from "@/lib/admins";
import { getCurrentProfile, signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 11 integration tests: Owner/Admin optional link to an Employee
 * record. Mirrors tickets 04/07's testing style — calls the service-layer
 * functions directly against a real local Supabase instance, no mocking.
 * Prerequisite: `supabase start` (or `npm run supabase:start`) must be
 * running and `.env.local` populated.
 *
 * Covers: (1) a linked Admin can see their own linked Employee's
 * name/position, even with zero `employees` permission grants; (2) an
 * unlinked Admin sees nothing (null, not an error); (3) unlinking hides it
 * again; (4) deleting the linked Employee record nulls out the profile's
 * `employee_id` (FK `on delete set null`, ticket 07) rather than crashing,
 * and the now-unlinked profile's own view shows nothing.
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

async function seedEmployee(name: string, position: string) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("employees")
    .insert({ name, position })
    .select("id")
    .single();

  if (error || !data) {
    throw error ?? new Error("Failed to seed test Employee");
  }

  return data.id as string;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

describe("getOwnLinkedEmployee", () => {
  it("shows a linked Admin their own Employee's name/position, with zero employees grants", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("linked");
    const adminPassword = "Admin-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    const employeeId = await seedEmployee("Self Link Employee", "Support Lead");

    await setAdminEmployeeLink(ownerClient, adminId, employeeId);

    const adminClient = await signInAs(adminUsername, adminPassword);
    const profile = await getCurrentProfile(adminClient);
    expect(profile?.employee_id).toBe(employeeId);

    // This Admin has no permission_grants rows at all — proves this isn't
    // gated by employees:read.
    const linked = await getOwnLinkedEmployee(adminClient, profile!);
    expect(linked).toEqual({
      id: employeeId,
      name: "Self Link Employee",
      position: "Support Lead",
    });

    // And a raw direct query on the Admin's own client also succeeds,
    // proving the RLS policy itself (not just the service function) grants
    // this — the acceptance criterion's "the profile view" pattern.
    const { data: direct, error: directError } = await adminClient
      .from("employees")
      .select("id, name, position")
      .eq("id", employeeId)
      .maybeSingle();
    expect(directError).toBeNull();
    expect(direct).toEqual({
      id: employeeId,
      name: "Self Link Employee",
      position: "Support Lead",
    });
  });

  it("returns null (no section) for an unlinked Admin", async () => {
    const adminUsername = uniqueUsername("unlinked");
    const adminPassword = "Admin-Password-1";
    await seedAdmin(adminUsername, adminPassword);

    const adminClient = await signInAs(adminUsername, adminPassword);
    const profile = await getCurrentProfile(adminClient);
    expect(profile?.employee_id).toBeNull();

    const linked = await getOwnLinkedEmployee(adminClient, profile!);
    expect(linked).toBeNull();
  });

  it("hides the section again after the Owner unlinks the Employee", async () => {
    const ownerUsername = uniqueUsername("owner2");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("unlink");
    const adminPassword = "Admin-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    const employeeId = await seedEmployee("Unlink Test Employee", "Analyst");

    await setAdminEmployeeLink(ownerClient, adminId, employeeId);
    await setAdminEmployeeLink(ownerClient, adminId, null);

    const adminClient = await signInAs(adminUsername, adminPassword);
    const profile = await getCurrentProfile(adminClient);
    expect(profile?.employee_id).toBeNull();

    const linked = await getOwnLinkedEmployee(adminClient, profile!);
    expect(linked).toBeNull();
  });

  it("does not crash and clears employee_id when the linked Employee is deleted (FK on delete set null)", async () => {
    const ownerUsername = uniqueUsername("owner3");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("cascade");
    const adminPassword = "Admin-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    const employeeId = await seedEmployee("Cascade Test Employee", "Recruiter");

    await setAdminEmployeeLink(ownerClient, adminId, employeeId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { error: deleteError } = await serviceRole
      .from("employees")
      .delete()
      .eq("id", employeeId);
    expect(deleteError).toBeNull();

    const { data: profileRow, error: profileError } = await serviceRole
      .from("profiles")
      .select("employee_id")
      .eq("id", adminId)
      .single();
    expect(profileError).toBeNull();
    expect(profileRow?.employee_id).toBeNull();

    // End-to-end: the now-unlinked Admin's own profile view shows nothing,
    // and fetching it does not throw.
    const adminClient = await signInAs(adminUsername, adminPassword);
    const profile = await getCurrentProfile(adminClient);
    expect(profile?.employee_id).toBeNull();

    const linked = await getOwnLinkedEmployee(adminClient, profile!);
    expect(linked).toBeNull();
  });
});
