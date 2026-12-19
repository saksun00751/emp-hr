import { describe, expect, it } from "vitest";
import {
  PermissionDeniedError,
  createLeaveType,
  listAllLeaveTypes,
  renameLeaveType,
  saveLeaveTypeRules,
  setLeaveTypeActive,
} from "@/lib/leave-types";
import { getBalance, listLeaveTypes } from "@/lib/leave";
import { adjustBalance } from "@/lib/leave-balances";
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

    expect(type).toMatchObject({ name, isActive: true, tiers: [] });
    expect((await listLeaveTypes()).some((t) => t.id === type.id)).toBe(true);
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

describe("entitlement rules and adjustments", () => {
  const year = new Date().getFullYear();

  it("replaces the tiers and carry-over cap", async () => {
    const supabase = await ownerClient();
    const type = await createLeaveType(supabase, { name: unique("ลาพักร้อน") });

    await saveLeaveTypeRules(supabase, type.id, { tiers: [{ minYears: 1, days: 6 }, { minYears: 3, days: 8 }], carryOverMaxDays: 5 });
    await saveLeaveTypeRules(supabase, type.id, { tiers: [{ minYears: 1, days: 7 }], carryOverMaxDays: 2 });

    expect(await listAllLeaveTypes(supabase)).toContainEqual(
      expect.objectContaining({ id: type.id, carryOverMaxDays: 2, tiers: [{ minYears: 1, days: 7 }] })
    );
  });

  it("stores the total adjustment for the year and shows it to the Employee", async () => {
    const supabase = await ownerClient();
    const personId = await seedEmployee();
    const type = await createLeaveType(supabase, { name: unique("ลากิจ") });

    await adjustBalance(supabase, { personId, leaveTypeId: type.id, year, adjustedDays: 4, note: "ทดสอบ" });
    await adjustBalance(supabase, { personId, leaveTypeId: type.id, year, adjustedDays: 6.5, note: "ทดสอบ" });

    expect(await getBalance(personId)).toContainEqual(expect.objectContaining({ leaveTypeId: type.id, remainingDays: 6.5 }));
  });

  it("rejects invalid day counts and a missing reason", async () => {
    const supabase = await ownerClient();
    const personId = await seedEmployee();
    const type = await createLeaveType(supabase, { name: unique("ลาคลอด") });
    const input = { personId, leaveTypeId: type.id, year };

    await expect(adjustBalance(supabase, { ...input, adjustedDays: 1.25, note: "x" })).rejects.toThrow("ครึ่งวัน");
    await expect(adjustBalance(supabase, { ...input, adjustedDays: 1, note: " " })).rejects.toThrow("เหตุผล");
    await expect(saveLeaveTypeRules(supabase, type.id, { tiers: [{ minYears: 1, days: -1 }], carryOverMaxDays: 0 })).rejects.toThrow();
  });
});
