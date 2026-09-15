import { describe, expect, it } from "vitest";
import {
  createEmployee,
  deleteEmployee,
  getEmployee,
  listEmployees,
  PermissionDeniedError,
  updateEmployee,
} from "@/lib/employees";
import { setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 07 integration tests: Employee CRUD with permission enforcement.
 * Mirrors tickets 04/05's testing style — calls lib/employees.ts's
 * service-layer functions directly against a real local Supabase instance,
 * no mocking. Prerequisite: `supabase start` (or `npm run supabase:start`)
 * must be running and `.env.local` populated.
 *
 * For each of create/read/update/delete: an Admin WITH the grant succeeds,
 * an Admin WITHOUT it is denied both at the service layer
 * (`PermissionDeniedError`) and at RLS (a direct query on the caller's own
 * client persists/returns nothing), and the underlying data is unchanged.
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

/** Seeds an Employee directly via the service-role client. */
async function seedEmployee(overrides: Partial<{ name: string; position: string }> = {}) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("employees")
    .insert({
      name: overrides.name ?? "Seeded Employee",
      position: overrides.position ?? "Engineer",
    })
    .select("id")
    .single();

  if (error || !data) {
    throw error ?? new Error("Failed to seed test Employee");
  }

  return data.id as string;
}

describe("createEmployee", () => {
  it("lets an Owner create an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employee = await createEmployee(ownerClient, {
      name: "Ada Lovelace",
      position: "Engineer",
      email: "ada@example.com",
    });

    expect(employee.name).toBe("Ada Lovelace");
    expect(employee.position).toBe("Engineer");
  });

  it("lets an Admin granted employees:create create an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("creator");
    const adminPassword = "Creator-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(ownerClient, adminId, "employees", "create", true);

    const adminClient = await signInAs(adminUsername, adminPassword);
    const employee = await createEmployee(adminClient, {
      name: "Grace Hopper",
      position: "Rear Admiral",
    });

    expect(employee.name).toBe("Grace Hopper");
  });

  it("denies an Admin without employees:create, both in service and via RLS", async () => {
    const adminUsername = uniqueUsername("nocreate");
    const adminPassword = "NoCreate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      createEmployee(adminClient, { name: "Should Not Exist", position: "N/A" })
    ).rejects.toThrow(PermissionDeniedError);

    // RLS gate: even bypassing lib/employees.ts entirely.
    const { data } = await adminClient
      .from("employees")
      .insert({ name: "Should Not Exist", position: "N/A" })
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: check } = await serviceRole
      .from("employees")
      .select("id")
      .eq("name", "Should Not Exist");
    expect(check ?? []).toHaveLength(0);
  });
});

describe("listEmployees / getEmployee", () => {
  it("lets an Owner list and read a single Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employeeId = await seedEmployee({ name: "Listable Employee" });

    const employees = await listEmployees(ownerClient);
    expect(employees.some((e) => e.id === employeeId)).toBe(true);

    const single = await getEmployee(ownerClient, employeeId);
    expect(single?.name).toBe("Listable Employee");
  });

  it("lets an Admin granted employees:read list and read, but read-only (no update/delete) still works for read", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("reader");
    const adminPassword = "Reader-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(ownerClient, adminId, "employees", "read", true);

    const employeeId = await seedEmployee({ name: "Read Only Target" });

    const adminClient = await signInAs(adminUsername, adminPassword);
    const employees = await listEmployees(adminClient);
    expect(employees.some((e) => e.id === employeeId)).toBe(true);

    const single = await getEmployee(adminClient, employeeId);
    expect(single?.name).toBe("Read Only Target");

    // User story 22: read-only access without update permission is denied
    // update, both in service and via RLS, while read keeps working.
    await expect(
      updateEmployee(adminClient, employeeId, { name: "Hijacked Name" })
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await adminClient
      .from("employees")
      .update({ name: "Hijacked Name Direct" })
      .eq("id", employeeId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("employees")
      .select("name")
      .eq("id", employeeId)
      .single();
    expect(unchanged?.name).toBe("Read Only Target");
  });

  it("denies an Admin without employees:read, both in service and via RLS", async () => {
    const employeeId = await seedEmployee({ name: "Hidden Employee" });

    const adminUsername = uniqueUsername("noread");
    const adminPassword = "NoRead-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(listEmployees(adminClient)).rejects.toThrow(
      PermissionDeniedError
    );
    await expect(getEmployee(adminClient, employeeId)).rejects.toThrow(
      PermissionDeniedError
    );

    // RLS gate: a direct select bypassing lib/employees.ts returns nothing.
    const { data } = await adminClient
      .from("employees")
      .select("id")
      .eq("id", employeeId);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("updateEmployee", () => {
  it("lets an Owner update an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employeeId = await seedEmployee({ name: "Before Update" });
    const updated = await updateEmployee(ownerClient, employeeId, {
      name: "After Update",
    });
    expect(updated.name).toBe("After Update");
  });

  it("lets an Admin granted employees:update update an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("updater");
    const adminPassword = "Updater-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(ownerClient, adminId, "employees", "update", true);

    const employeeId = await seedEmployee({ name: "Original Name" });
    const adminClient = await signInAs(adminUsername, adminPassword);
    const updated = await updateEmployee(adminClient, employeeId, {
      position: "Senior Engineer",
    });
    expect(updated.position).toBe("Senior Engineer");
    expect(updated.name).toBe("Original Name");
  });

  it("denies an Admin without employees:update, both in service and via RLS", async () => {
    const employeeId = await seedEmployee({ name: "Protected Name" });

    const adminUsername = uniqueUsername("noupdate");
    const adminPassword = "NoUpdate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      updateEmployee(adminClient, employeeId, { name: "Attacker Name" })
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await adminClient
      .from("employees")
      .update({ name: "Attacker Name Direct" })
      .eq("id", employeeId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("employees")
      .select("name")
      .eq("id", employeeId)
      .single();
    expect(unchanged?.name).toBe("Protected Name");
  });
});

describe("deleteEmployee", () => {
  it("lets an Owner delete an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employeeId = await seedEmployee({ name: "Delete Me" });
    await deleteEmployee(ownerClient, employeeId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data } = await serviceRole
      .from("employees")
      .select("id")
      .eq("id", employeeId)
      .maybeSingle();
    expect(data).toBeNull();
  });

  it("lets an Admin granted employees:delete delete an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("deleter");
    const adminPassword = "Deleter-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(ownerClient, adminId, "employees", "delete", true);

    const employeeId = await seedEmployee({ name: "Delete Me Too" });
    const adminClient = await signInAs(adminUsername, adminPassword);
    await deleteEmployee(adminClient, employeeId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data } = await serviceRole
      .from("employees")
      .select("id")
      .eq("id", employeeId)
      .maybeSingle();
    expect(data).toBeNull();
  });

  it("denies an Admin without employees:delete, both in service and via RLS", async () => {
    const employeeId = await seedEmployee({ name: "Survivor" });

    const adminUsername = uniqueUsername("nodelete");
    const adminPassword = "NoDelete-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(deleteEmployee(adminClient, employeeId)).rejects.toThrow(
      PermissionDeniedError
    );

    const { data } = await adminClient
      .from("employees")
      .delete()
      .eq("id", employeeId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("employees")
      .select("id")
      .eq("id", employeeId)
      .maybeSingle();
    expect(unchanged).not.toBeNull();
  });
});
