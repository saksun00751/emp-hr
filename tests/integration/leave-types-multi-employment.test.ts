import { describe, expect, it } from "vitest";
import { listYearBalances } from "@/lib/leave-balances";
import { countEligibleEmployees, createLeaveType, saveLeaveTypeRules } from "@/lib/leave-types";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { ownerSession, unique } from "./fuel-helpers";

/**
 * A Person can hold more than one eligible employment (for example a rehire that
 * overlaps). Leave quota is per Person, so such a Person must count once: before,
 * bulk "give everyone N days" sent the same (person, leave type) key twice and
 * Postgres rejected it with "ON CONFLICT DO UPDATE command cannot affect row a
 * second time".
 */
async function seedPersonWithTwoActiveEmployments() {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error } = await admin
    .from("people")
    .insert({ first_name: "หลายสัญญา", last_name: unique("ทดสอบ") })
    .select("id")
    .single();
  if (error || !person) throw error ?? new Error("seed person failed");
  const { error: employmentError } = await admin.from("employments").insert(
    [1, 2].map((n) => ({
      person_id: person.id,
      position: "ทดสอบ",
      start_date: "2026-01-01",
      status: "active",
      employee_code: `MULTI-${crypto.randomUUID().slice(0, 8)}-${n}`,
    }))
  );
  if (employmentError) throw employmentError;
  return person.id as string;
}

async function cleanup(personId: string, leaveTypeId: string) {
  const admin = createServiceRoleSupabaseClient();
  await admin.from("leave_balances").delete().eq("person_id", personId);
  await admin.from("leave_types").delete().eq("id", leaveTypeId);
  await admin.from("employments").delete().eq("person_id", personId);
  await admin.from("people").delete().eq("id", personId);
}

describe("a Person with two active employments", () => {
  it("gets one row per leave type when a year is filled", async () => {
    const { supabase } = await ownerSession();
    const personId = await seedPersonWithTwoActiveEmployments();
    const type = await createLeaveType(supabase, { name: unique("ลาหลายสัญญา") });
    try {
      await saveLeaveTypeRules(supabase, type.id, { tiers: [{ minYears: 0, days: 12 }], carryOverMaxDays: 0 });
      const rows = (await listYearBalances(supabase, 2027)).filter((r) => r.personId === personId);
      expect(rows).toHaveLength(1);
      expect(rows[0].balances.filter((b) => b.leaveTypeId === type.id)).toEqual([expect.objectContaining({ remainingDays: 12 })]);
    } finally {
      await cleanup(personId, type.id);
    }
  });

  it("is counted once as an eligible employee", async () => {
    const { supabase } = await ownerSession();
    const before = await countEligibleEmployees(supabase);
    const personId = await seedPersonWithTwoActiveEmployments();
    const type = await createLeaveType(supabase, { name: unique("นับครั้งเดียว") });
    try {
      expect(await countEligibleEmployees(supabase)).toBe(before + 1);
    } finally {
      await cleanup(personId, type.id);
    }
  });
});
