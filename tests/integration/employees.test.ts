import { describe, expect, it } from "vitest";
import {
  createEmployee,
  deleteEmployee,
  getEmployee,
  listEmployees,
  PermissionDeniedError,
  resetEmployeeAppPassword,
  updateEmployee,
  type CreateEmployeeInput,
} from "@/lib/employees";
import { setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Integration tests: Employee CRUD (Person + Employment) with permission
 * enforcement. Calls lib/employees.ts's service-layer functions directly
 * against a real local Supabase instance, no mocking. Prerequisite:
 * `supabase start` (or `npm run supabase:start`) must be running and
 * `.env.local` populated.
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

/** A fresh 10-digit number each call, so App Credential username uniqueness never collides between tests. */
function uniquePhone(): string {
  return `0${Math.floor(Math.random() * 1_000_000_000)
    .toString()
    .padStart(9, "0")}`;
}

function minimalInput(
  overrides: Partial<{
    firstName: string;
    lastName: string;
    position: string;
    phone: string;
    appPassword: string;
  }> = {}
): CreateEmployeeInput {
  return {
    person: {
      firstName: overrides.firstName ?? "Ada",
      lastName: overrides.lastName ?? "Lovelace",
      phone: overrides.phone ?? uniquePhone(),
      appPassword: overrides.appPassword ?? "secret1",
    },
    employment: {
      position: overrides.position ?? "Engineer",
      startDate: "2026-01-01",
    },
  };
}

/** Seeds an Employee (Person + Employment) directly via the service-role client. */
async function seedEmployee(
  overrides: Partial<{ firstName: string; lastName: string; position: string }> = {}
) {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error: personError } = await admin
    .from("people")
    .insert({
      first_name: overrides.firstName ?? "Seeded",
      last_name: overrides.lastName ?? "Employee",
    })
    .select("id")
    .single();

  if (personError || !person) {
    throw personError ?? new Error("Failed to seed test Person");
  }

  const { data: employment, error: employmentError } = await admin
    .from("employments")
    .insert({
      person_id: person.id,
      position: overrides.position ?? "Engineer",
      start_date: "2026-01-01",
    })
    .select("id")
    .single();

  if (employmentError || !employment) {
    throw employmentError ?? new Error("Failed to seed test Employment");
  }

  return { personId: person.id as string, employmentId: employment.id as string };
}

describe("createEmployee", () => {
  it("lets an Owner create an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employee = await createEmployee(ownerClient, {
      person: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        phone: uniquePhone(),
        appPassword: "secret1",
      },
      employment: { position: "Engineer", startDate: "2026-01-01" },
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
    const employee = await createEmployee(
      adminClient,
      minimalInput({ firstName: "Grace", lastName: "Hopper", position: "Rear Admiral" })
    );

    expect(employee.name).toBe("Grace Hopper");
  });

  it("denies an Admin without employees:create, both in service and via RLS", async () => {
    const adminUsername = uniqueUsername("nocreate");
    const adminPassword = "NoCreate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      createEmployee(adminClient, minimalInput({ firstName: "Should", lastName: "NotExist" }))
    ).rejects.toThrow(PermissionDeniedError);

    // RLS gate: even bypassing lib/employees.ts entirely.
    const { data } = await adminClient
      .from("people")
      .insert({ first_name: "Should", last_name: "NotExist" })
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: check } = await serviceRole
      .from("people")
      .select("id")
      .eq("first_name", "Should")
      .eq("last_name", "NotExist");
    expect(check ?? []).toHaveLength(0);
  });
});

describe("listEmployees / getEmployee", () => {
  it("lets an Owner list and read a single Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const { personId } = await seedEmployee({ firstName: "Listable", lastName: "Employee" });

    const employees = await listEmployees(ownerClient);
    expect(employees.some((e) => e.id === personId)).toBe(true);

    const single = await getEmployee(ownerClient, personId);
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

    const { personId, employmentId } = await seedEmployee({
      firstName: "Read",
      lastName: "OnlyTarget",
    });

    const adminClient = await signInAs(adminUsername, adminPassword);
    const employees = await listEmployees(adminClient);
    expect(employees.some((e) => e.id === personId)).toBe(true);

    const single = await getEmployee(adminClient, personId);
    expect(single?.name).toBe("Read OnlyTarget");

    // User story 22: read-only access without update permission is denied
    // update, both in service and via RLS, while read keeps working.
    await expect(
      updateEmployee(
        adminClient,
        personId,
        employmentId,
        minimalInput({ firstName: "Hijacked", lastName: "Name" })
      )
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await adminClient
      .from("people")
      .update({ first_name: "Hijacked" })
      .eq("id", personId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("people")
      .select("first_name")
      .eq("id", personId)
      .single();
    expect(unchanged?.first_name).toBe("Read");
  });

  it("denies an Admin without employees:read, both in service and via RLS", async () => {
    const { personId } = await seedEmployee({ firstName: "Hidden", lastName: "Employee" });

    const adminUsername = uniqueUsername("noread");
    const adminPassword = "NoRead-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(listEmployees(adminClient)).rejects.toThrow(
      PermissionDeniedError
    );
    await expect(getEmployee(adminClient, personId)).rejects.toThrow(
      PermissionDeniedError
    );

    // RLS gate: a direct select bypassing lib/employees.ts returns nothing.
    const { data } = await adminClient
      .from("people")
      .select("id")
      .eq("id", personId);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("updateEmployee", () => {
  it("lets an Owner update an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const { personId, employmentId } = await seedEmployee({
      firstName: "Before",
      lastName: "Update",
    });
    const updated = await updateEmployee(
      ownerClient,
      personId,
      employmentId,
      minimalInput({ firstName: "After", lastName: "Update" })
    );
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

    const { personId, employmentId } = await seedEmployee({
      firstName: "Original",
      lastName: "Name",
    });
    const adminClient = await signInAs(adminUsername, adminPassword);
    const updated = await updateEmployee(
      adminClient,
      personId,
      employmentId,
      minimalInput({ firstName: "Original", lastName: "Name", position: "Senior Engineer" })
    );
    expect(updated.position).toBe("Senior Engineer");
    expect(updated.name).toBe("Original Name");
  });

  it("denies an Admin without employees:update, both in service and via RLS", async () => {
    const { personId, employmentId } = await seedEmployee({
      firstName: "Protected",
      lastName: "Name",
    });

    const adminUsername = uniqueUsername("noupdate");
    const adminPassword = "NoUpdate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      updateEmployee(
        adminClient,
        personId,
        employmentId,
        minimalInput({ firstName: "Attacker", lastName: "Name" })
      )
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await adminClient
      .from("people")
      .update({ first_name: "Attacker" })
      .eq("id", personId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("people")
      .select("first_name")
      .eq("id", personId)
      .single();
    expect(unchanged?.first_name).toBe("Protected");
  });
});

describe("deleteEmployee", () => {
  it("lets an Owner delete an Employee", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const { personId, employmentId } = await seedEmployee({
      firstName: "Delete",
      lastName: "Me",
    });
    await deleteEmployee(ownerClient, personId, employmentId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data } = await serviceRole
      .from("people")
      .select("id")
      .eq("id", personId)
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

    const { personId, employmentId } = await seedEmployee({
      firstName: "Delete",
      lastName: "MeToo",
    });
    const adminClient = await signInAs(adminUsername, adminPassword);
    await deleteEmployee(adminClient, personId, employmentId);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data } = await serviceRole
      .from("people")
      .select("id")
      .eq("id", personId)
      .maybeSingle();
    expect(data).toBeNull();
  });

  it("denies an Admin without employees:delete, both in service and via RLS", async () => {
    const { personId, employmentId } = await seedEmployee({
      firstName: "Survivor",
      lastName: "Name",
    });

    const adminUsername = uniqueUsername("nodelete");
    const adminPassword = "NoDelete-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      deleteEmployee(adminClient, personId, employmentId)
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await adminClient
      .from("people")
      .delete()
      .eq("id", personId)
      .select();
    expect(data ?? []).toHaveLength(0);

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: unchanged } = await serviceRole
      .from("people")
      .select("id")
      .eq("id", personId)
      .maybeSingle();
    expect(unchanged).not.toBeNull();
  });
});

describe("Employee App Credential (ADR-0004)", () => {
  it("normalizes the phone into app_username, hashes the password, and forces a change on first login", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const phone = `081-234-${Math.floor(1000 + Math.random() * 9000)}`;
    const employee = await createEmployee(
      ownerClient,
      minimalInput({
        firstName: "Cred",
        lastName: "Holder",
        phone,
        appPassword: "secret1",
      })
    );

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: row } = await serviceRole
      .from("people")
      .select("app_username, app_password_hash, app_must_change_password")
      .eq("id", employee.id)
      .single();

    expect(row?.app_username).toBe(phone.replace(/\D/g, ""));
    expect(row?.app_must_change_password).toBe(true);
    expect(row?.app_password_hash).toBeTruthy();
    expect(row?.app_password_hash).not.toBe("secret1");
  });

  it("rejects creating an Employee without a phone number", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const input = minimalInput({ firstName: "No", lastName: "Phone" });
    input.person.phone = null;

    await expect(createEmployee(ownerClient, input)).rejects.toThrow(
      "กรุณากรอกเบอร์โทรศัพท์"
    );
  });

  it("rejects creating an Employee without an app password", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const input = minimalInput({ firstName: "No", lastName: "Password" });
    input.person.appPassword = null;

    await expect(createEmployee(ownerClient, input)).rejects.toThrow(
      "กรุณากรอกรหัสผ่าน"
    );
  });

  it("rejects a phone number that normalizes to a username already in active use", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const phone = "089-999-" + Math.floor(1000 + Math.random() * 9000);
    await createEmployee(
      ownerClient,
      minimalInput({ firstName: "First", lastName: "Owner", phone })
    );

    await expect(
      createEmployee(
        ownerClient,
        minimalInput({ firstName: "Second", lastName: "Claimant", phone })
      )
    ).rejects.toThrow("เบอร์โทรศัพท์นี้ถูกใช้เป็นชื่อผู้ใช้แล้ว");
  });

  it("allows a later Employee to reuse a phone number freed by anonymizing the former holder", async () => {
    const serviceRole = createServiceRoleSupabaseClient();
    const phone = "086-111-" + Math.floor(1000 + Math.random() * 9000);
    const username = phone.replace(/\D/g, "");

    const { data: firstPerson, error: firstError } = await serviceRole
      .from("people")
      .insert({ first_name: "Former", last_name: "Holder", app_username: username })
      .select("id")
      .single();
    expect(firstError).toBeNull();

    const { error: conflictError } = await serviceRole
      .from("people")
      .insert({ first_name: "Blocked", last_name: "Claimant", app_username: username });
    expect(conflictError?.code).toBe("23505");

    await serviceRole
      .from("people")
      .update({ anonymized_at: new Date().toISOString() })
      .eq("id", firstPerson!.id);

    const { error: reuseError } = await serviceRole
      .from("people")
      .insert({ first_name: "New", last_name: "Claimant", app_username: username });
    expect(reuseError).toBeNull();
  });
});

describe("resetEmployeeAppPassword", () => {
  it("lets an Admin granted employees:create reset an Employee's App Credential password", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const adminUsername = uniqueUsername("resetter");
    const adminPassword = "Resetter-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(ownerClient, adminId, "employees", "create", true);

    const employee = await createEmployee(
      ownerClient,
      minimalInput({ firstName: "Reset", lastName: "Target", appPassword: "original1" })
    );

    const serviceRole = createServiceRoleSupabaseClient();
    const { data: before } = await serviceRole
      .from("people")
      .select("app_password_hash")
      .eq("id", employee.id)
      .single();

    // Clear the forced-change flag first, so the reset below proves it flips
    // back to true rather than having simply never been cleared.
    await serviceRole
      .from("people")
      .update({ app_must_change_password: false })
      .eq("id", employee.id);

    const adminClient = await signInAs(adminUsername, adminPassword);
    const result = await resetEmployeeAppPassword(adminClient, employee.id, "newpass1");
    expect(result.appUsername).toBe(employee.appUsername);

    const { data: after } = await serviceRole
      .from("people")
      .select("app_password_hash, app_must_change_password")
      .eq("id", employee.id)
      .single();

    expect(after?.app_password_hash).not.toBe(before?.app_password_hash);
    expect(after?.app_must_change_password).toBe(true);
  });

  it("denies an Admin without employees:create from resetting an Employee's App Credential password", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const employee = await createEmployee(ownerClient, minimalInput({ firstName: "Protected", lastName: "Cred" }));

    const adminUsername = uniqueUsername("noreset");
    const adminPassword = "NoReset-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const adminClient = await signInAs(adminUsername, adminPassword);

    await expect(
      resetEmployeeAppPassword(adminClient, employee.id, "attacker1")
    ).rejects.toThrow(PermissionDeniedError);
  });
});
