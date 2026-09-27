import { describe, expect, it } from "vitest";
import {
  PermissionDeniedError,
  createLeaveType,
  listAllLeaveTypes,
  listLeaveTypeBalances,
  renameLeaveType,
  setBalanceForAll,
  setBalances,
  setLeaveTypeActive,
} from "@/lib/leave-types";
import { getBalance, listLeaveTypes } from "@/lib/leave";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Integration tests: Leave Type / Leave Balance admin service layer. Real
 * local Supabase, no mocking — same conventions as leave.test.ts.
 */

function unique(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedAccount(username: string, password: string, role: "owner" | "admin") {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("Failed to create test account");
  const { error: profileError } = await admin.from("profiles").insert({ id: data.user.id, username, role });
  if (profileError) throw profileError;
  return data.user.id as string;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function ownerClient() {
  const username = unique("owner");
  await seedAccount(username, "Sup3r-Secret!", "owner");
  return signInAs(username, "Sup3r-Secret!");
}

async function seedEmployee(status: "active" | "probation" | "terminated" = "active") {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: unique("โควตา") })
    .select("id")
    .single();
  if (error || !person) throw error ?? new Error("Failed to seed Person");
  const { error: employmentError } = await admin
    .from("employments")
    .insert({ person_id: person.id, position: "ทดสอบ", start_date: "2026-01-01", status });
  if (employmentError) throw employmentError;
  return person.id as string;
}

describe("createLeaveType", () => {
  it("creates an active type that the Employee App lists", async () => {
    const supabase = await ownerClient();
    const name = unique("ลาพักร้อน");

    const type = await createLeaveType(supabase, { name });

    expect(type).toMatchObject({ name, isActive: true, balanceCount: 0 });
    expect((await listLeaveTypes()).some((t) => t.id === type.id)).toBe(true);
  });

  it("grants default days to active/probation Employees only", async () => {
    const supabase = await ownerClient();
    const active = await seedEmployee("active");
    const probation = await seedEmployee("probation");
    const terminated = await seedEmployee("terminated");

    const type = await createLeaveType(supabase, { name: unique("ลาป่วย"), defaultDays: 30 });

    expect(await getBalance(active)).toContainEqual(expect.objectContaining({ leaveTypeId: type.id, remainingDays: 30 }));
    expect(await getBalance(probation)).toContainEqual(expect.objectContaining({ leaveTypeId: type.id, remainingDays: 30 }));
    expect((await getBalance(terminated)).some((b) => b.leaveTypeId === type.id)).toBe(false);
  });

  it("rejects a duplicate name case-insensitively", async () => {
    const supabase = await ownerClient();
    const name = unique("Vacation");
    await createLeaveType(supabase, { name });

    await expect(createLeaveType(supabase, { name: name.toUpperCase() })).rejects.toThrow("มีประเภทการลาชื่อนี้อยู่แล้ว");
  });

  it("denies an Admin without leave:create", async () => {
    const username = unique("admin");
    await seedAccount(username, "Sup3r-Secret!", "admin");
    const supabase = await signInAs(username, "Sup3r-Secret!");

    await expect(createLeaveType(supabase, { name: unique("ลากิจ") })).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("rename / activate", () => {
  it("renames and deactivates; inactive types disappear from the Employee App but stay in admin", async () => {
    const supabase = await ownerClient();
    const type = await createLeaveType(supabase, { name: unique("ลากิจ") });
    const renamed = unique("ลากิจส่วนตัว");

    await renameLeaveType(supabase, type.id, renamed);
    await setLeaveTypeActive(supabase, type.id, false);

    expect((await listLeaveTypes()).some((t) => t.id === type.id)).toBe(false);
    expect(await listAllLeaveTypes(supabase)).toContainEqual(expect.objectContaining({ id: type.id, name: renamed, isActive: false }));

    await setLeaveTypeActive(supabase, type.id, true);
    expect((await listLeaveTypes()).some((t) => t.id === type.id)).toBe(true);
  });
});

describe("balances", () => {
  it("sets individual balances and lists them per Employee", async () => {
    const supabase = await ownerClient();
    const personId = await seedEmployee();
    const type = await createLeaveType(supabase, { name: unique("ลาพักร้อน") });

    const before = await listLeaveTypeBalances(supabase, type.id);
    expect(before).toContainEqual(expect.objectContaining({ personId, remainingDays: null }));

    await setBalances(supabase, type.id, [{ personId, days: 6.5 }]);

    const after = await listLeaveTypeBalances(supabase, type.id);
    expect(after).toContainEqual(expect.objectContaining({ personId, remainingDays: 6.5 }));
    expect((await listAllLeaveTypes(supabase)).find((t) => t.id === type.id)?.balanceCount).toBeGreaterThanOrEqual(1);
  });

  it("setBalanceForAll fills only missing balances unless overwrite is on", async () => {
    const supabase = await ownerClient();
    const kept = await seedEmployee();
    const filled = await seedEmployee();
    const type = await createLeaveType(supabase, { name: unique("ลาบวช") });
    await setBalances(supabase, type.id, [{ personId: kept, days: 2 }]);

    await setBalanceForAll(supabase, type.id, 10, false);
    let rows = await listLeaveTypeBalances(supabase, type.id);
    expect(rows).toContainEqual(expect.objectContaining({ personId: kept, remainingDays: 2 }));
    expect(rows).toContainEqual(expect.objectContaining({ personId: filled, remainingDays: 10 }));

    await setBalanceForAll(supabase, type.id, 12, true);
    rows = await listLeaveTypeBalances(supabase, type.id);
    expect(rows).toContainEqual(expect.objectContaining({ personId: kept, remainingDays: 12 }));
  });

  it("rejects invalid day counts", async () => {
    const supabase = await ownerClient();
    const personId = await seedEmployee();
    const type = await createLeaveType(supabase, { name: unique("ลาคลอด") });

    await expect(setBalances(supabase, type.id, [{ personId, days: -1 }])).rejects.toThrow();
    await expect(setBalances(supabase, type.id, [{ personId, days: 1.25 }])).rejects.toThrow("ครึ่งวัน");
  });
});
