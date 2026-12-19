import { describe, expect, it } from "vitest";
import {
  LeaveError,
  cancelRequest,
  decide,
  getBalance,
  listLeaveTypes,
  listPendingRequests,
  listRequests,
  submitRequest,
} from "@/lib/leave";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

// Requests and seeded balances must fall in the same year, and getBalance reads the current one.
const YEAR = new Date().getFullYear();
/** day(1) is the first Monday of October, so day(1)..day(6) never include a Sunday. */
function day(n: number): string {
  const date = new Date(Date.UTC(YEAR, 9, 1));
  date.setUTCDate(1 + ((8 - date.getUTCDay()) % 7) + n - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Integration tests: Leave service layer. Real local Supabase, no mocking,
 * same convention as tests/integration/employees.test.ts.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedOwner(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Owner");
  }
  const { error: profileError } = await admin
    .from("profiles")
    .insert({ id: userData.user.id, username, role: "owner" });
  if (profileError) {
    throw profileError;
  }
  return userData.user.id as string;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedLeaveType(name = `ลาป่วย ${crypto.randomUUID().slice(0, 8)}`) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("leave_types").insert({ name }).select("id").single();
  if (error || !data) throw error ?? new Error("Failed to seed Leave Type");
  return data.id as string;
}

async function seedPerson() {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed Person");
  return data.id as string;
}

async function seedBalance(personId: string, leaveTypeId: string, remainingDays: number) {
  const admin = createServiceRoleSupabaseClient();
  const { error } = await admin
    .from("leave_balances")
    .insert({ person_id: personId, leave_type_id: leaveTypeId, year: YEAR, adjusted_days: remainingDays, is_manual: true });
  if (error) throw error;
}

describe("listLeaveTypes / getBalance", () => {
  it("lists only active Leave Types", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const activeId = await seedLeaveType(`ลาพักร้อน (active) ${suffix}`);
    const inactiveId = await seedLeaveType(`ลากิจ (inactive) ${suffix}`);
    const admin = createServiceRoleSupabaseClient();
    await admin.from("leave_types").update({ is_active: false }).eq("id", inactiveId);

    const types = await listLeaveTypes();

    expect(types.some((t) => t.id === activeId)).toBe(true);
    expect(types.some((t) => t.id === inactiveId)).toBe(false);
  });

  it("returns an Employee's balances with Leave Type names", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 8);

    const balances = await getBalance(personId);

    expect(balances).toEqual([
      expect.objectContaining({ leaveTypeId, remainingDays: 8 }),
    ]);
    expect(balances[0].leaveTypeName.length).toBeGreaterThan(0);
  });
});

describe("submitRequest with an attachment", () => {
  function makeFile(name = "sick-note.jpg", type = "image/jpeg"): File {
    return new File([new Uint8Array([1, 2, 3])], name, { type });
  }

  it("uploads the attachment and returns a usable signed URL", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);

    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ลาป่วย",
      attachmentFile: makeFile(),
    });

    expect(request.attachmentUrl).toEqual(expect.any(String));
    expect(request.attachmentUrl).toMatch(/^https?:\/\//);
  });

  it("never uploads the attachment when the balance check rejects first", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 1);

    await expect(
      submitRequest(personId, {
        leaveTypeId,
        startDate: day(1),
        endDate: day(5),
        reason: "ลาป่วย",
        attachmentFile: makeFile(),
      })
    ).rejects.toMatchObject({ code: "insufficient_balance" });

    const admin = createServiceRoleSupabaseClient();
    const { data } = await admin.storage.from("leave-attachments").list(personId);
    expect(data ?? []).toHaveLength(0);
  });

  it("has no attachmentUrl when no file was submitted", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);

    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ลากิจ",
    });

    expect(request.attachmentUrl).toBeNull();
  });
});

describe("submitRequest", () => {
  it("succeeds when the requested days are within the remaining balance", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);

    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(3),
      reason: "ลาพักผ่อน",
    });

    expect(request.status).toBe("pending");
    expect(request.leaveTypeName.length).toBeGreaterThan(0);
  });

  it("rejects when the requested days exceed the remaining balance", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 1);

    await expect(
      submitRequest(personId, {
        leaveTypeId,
        startDate: day(1),
        endDate: day(3),
        reason: "ลาพักผ่อน",
      })
    ).rejects.toMatchObject({ code: "insufficient_balance" });
  });

  it("rejects when the Employee has no balance row for that Leave Type at all", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();

    await expect(
      submitRequest(personId, {
        leaveTypeId,
        startDate: day(1),
        endDate: day(1),
        reason: "ลากิจ",
      })
    ).rejects.toBeInstanceOf(LeaveError);
  });
});

describe("cancelRequest", () => {
  it("cancels a Pending request", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ลากิจ",
    });

    const cancelled = await cancelRequest(personId, request.id);

    expect(cancelled.status).toBe("cancelled");
  });

  it("rejects cancelling a request that's already been decided", async () => {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    const ownerClient = await signInAs(ownerUsername, ownerPassword);

    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ลากิจ",
    });
    await decide(ownerClient, request.id, "approved", null);

    await expect(cancelRequest(personId, request.id)).rejects.toMatchObject({
      code: "not_pending",
    });
  });
});

describe("listRequests", () => {
  it("lists an Employee's own requests, most recent first", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 10);
    await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ครั้งที่ 1",
    });
    await submitRequest(personId, {
      leaveTypeId,
      startDate: day(5),
      endDate: day(5),
      reason: "ครั้งที่ 2",
    });

    const requests = await listRequests(personId);

    expect(requests).toHaveLength(2);
    expect(requests[0].reason).toBe("ครั้งที่ 2");
  });
});

describe("decide (admin approve/reject)", () => {
  async function seedOwnerClient() {
    const ownerUsername = uniqueUsername("owner");
    const ownerPassword = "Owner-Password-1";
    await seedOwner(ownerUsername, ownerPassword);
    return signInAs(ownerUsername, ownerPassword);
  }

  it("approving deducts the requested days from the Leave Balance", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(3),
      reason: "ลาพักผ่อน",
    });

    const decided = await decide(ownerClient, request.id, "approved", "อนุมัติ");

    expect(decided.status).toBe("approved");
    const balances = await getBalance(personId);
    expect(balances[0].remainingDays).toBe(2);
  });

  it("rejecting does not change the Leave Balance", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(2),
      reason: "ลาพักผ่อน",
    });

    await decide(ownerClient, request.id, "rejected", "ไม่อนุมัติ");

    const balances = await getBalance(personId);
    expect(balances[0].remainingDays).toBe(5);
  });

  it("rejects approving the same request twice", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "ลากิจ",
    });
    await decide(ownerClient, request.id, "approved", null);

    await expect(decide(ownerClient, request.id, "approved", null)).rejects.toMatchObject({
      code: "not_pending",
    });
  });

  it("rejects approval when the balance has since dropped below what's needed", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 3);
    const request = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(3),
      reason: "ลาพักผ่อน",
    });

    // Balance changed after submission (e.g. Admin adjusted it down), before decision.
    const admin = createServiceRoleSupabaseClient();
    await admin
      .from("leave_balances")
      .update({ adjusted_days: 1 })
      .eq("person_id", personId)
      .eq("leave_type_id", leaveTypeId);

    await expect(decide(ownerClient, request.id, "approved", null)).rejects.toMatchObject({
      code: "insufficient_balance",
    });
  });

  it("listPendingRequests includes the Employee's name and excludes decided requests", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const pending = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(1),
      endDate: day(1),
      reason: "รออนุมัติ",
    });
    const toDecide = await submitRequest(personId, {
      leaveTypeId,
      startDate: day(5),
      endDate: day(5),
      reason: "จะอนุมัติ",
    });
    await decide(ownerClient, toDecide.id, "approved", null);

    const list = await listPendingRequests(ownerClient);

    expect(list.some((r) => r.id === pending.id)).toBe(true);
    expect(list.some((r) => r.id === toDecide.id)).toBe(false);
    expect(list.find((r) => r.id === pending.id)?.personName.length).toBeGreaterThan(0);
  });
});

describe("half days and holidays", () => {
  it("stores what the request costs: 0.5 for a half day, nothing for a company holiday", async () => {
    const personId = await seedPerson();
    const leaveTypeId = await seedLeaveType();
    await seedBalance(personId, leaveTypeId, 5);
    const holiday = day(9);
    await createServiceRoleSupabaseClient().from("holidays").upsert({ date: holiday, name: "ทดสอบ" });

    try {
      const half = await submitRequest(personId, { leaveTypeId, startDate: day(8), endDate: day(8), dayPart: "am", reason: "x" });
      expect(half).toMatchObject({ dayPart: "am", days: 0.5 });
      const around = await submitRequest(personId, { leaveTypeId, startDate: day(8), endDate: day(10), reason: "x" });
      expect(around.days).toBe(2);
      await expect(submitRequest(personId, { leaveTypeId, startDate: holiday, endDate: holiday, reason: "x" })).rejects.toMatchObject({
        code: "no_working_days",
      });
    } finally {
      await createServiceRoleSupabaseClient().from("holidays").delete().eq("date", holiday);
    }
  });
});
