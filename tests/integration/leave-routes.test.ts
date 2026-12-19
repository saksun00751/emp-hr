import { describe, expect, it } from "vitest";
import { GET as typesRoute } from "@/app/api/employee-app/leave/types/route";
import { GET as balanceRoute } from "@/app/api/employee-app/leave/balance/route";
import { GET as listRoute, POST as submitRoute } from "@/app/api/employee-app/leave/requests/route";
import { POST as cancelRoute } from "@/app/api/employee-app/leave/requests/[id]/cancel/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

// Requests and seeded balances must fall in the same year, and getBalance reads the current one.
const YEAR = new Date().getFullYear();
/** day(1) is the first Monday of October, so day(1)..day(6) never include a Sunday. */
function day(n: number): string {
  const date = new Date(Date.UTC(YEAR, 9, 1));
  date.setUTCDate(1 + ((8 - date.getUTCDay()) % 7) + n - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Route Handler integration tests for Leave, reusing the pattern
 * established in ticket 02/04: mint a real Employee App Access Token and
 * invoke the handler directly with a constructed Request.
 */

async function seedPersonWithBalance(remainingDays = 5) {
  const admin = createServiceRoleSupabaseClient();
  const { data: leaveType, error: leaveTypeError } = await admin
    .from("leave_types")
    .insert({ name: `ลากิจ ${crypto.randomUUID().slice(0, 8)}` })
    .select("id")
    .single();
  if (leaveTypeError || !leaveType) throw leaveTypeError ?? new Error("Failed to seed Leave Type");

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();
  if (personError || !person) throw personError ?? new Error("Failed to seed Person");

  await admin
    .from("leave_balances")
    .insert({ person_id: person.id, leave_type_id: leaveType.id, year: YEAR, adjusted_days: remainingDays, is_manual: true });

  const token = await signEmployeeAppAccessToken(person.id);
  return { personId: person.id as string, leaveTypeId: leaveType.id as string, token };
}

function authedRequest(url: string, token: string, init: RequestInit = {}): Request {
  return new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
}

describe("GET /api/employee-app/leave/types", () => {
  it("returns 200 with a list", async () => {
    const { token } = await seedPersonWithBalance();

    const response = await typesRoute(
      authedRequest("http://localhost/api/employee-app/leave/types", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(Array.isArray(data)).toBe(true);
  });
});

describe("GET /api/employee-app/leave/balance", () => {
  it("returns the Employee's own balances", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance(7);

    const response = await balanceRoute(
      authedRequest("http://localhost/api/employee-app/leave/balance", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toEqual([expect.objectContaining({ leaveTypeId, remainingDays: 7 })]);
  });
});

describe("POST /api/employee-app/leave/requests", () => {
  it("returns 201 on a valid submission (JSON body, no attachment)", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance();

    const response = await submitRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leave_type_id: leaveTypeId,
          start_date: day(1),
          end_date: day(1),
          reason: "ลากิจ",
        }),
      })
    );

    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data.status).toBe("pending");
  });

  it("returns 422 when the requested days exceed the balance", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance(1);

    const response = await submitRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leave_type_id: leaveTypeId,
          start_date: day(1),
          end_date: day(5),
          reason: "ลาพักร้อน",
        }),
      })
    );

    expect(response.status).toBe(422);
    const { error } = await response.json();
    expect(error.code).toBe("insufficient_balance");
  });

  it("returns 400 for a missing required field", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance();

    const response = await submitRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leave_type_id: leaveTypeId, start_date: day(1) }),
      })
    );

    expect(response.status).toBe(400);
  });
});

describe("GET /api/employee-app/leave/requests", () => {
  it("lists the Employee's own submitted requests", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance();
    await submitRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leave_type_id: leaveTypeId,
          start_date: day(1),
          end_date: day(1),
          reason: "ลากิจ",
        }),
      })
    );

    const response = await listRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.length).toBeGreaterThan(0);
  });
});

describe("POST /api/employee-app/leave/requests/:id/cancel", () => {
  it("cancels a pending request", async () => {
    const { token, leaveTypeId } = await seedPersonWithBalance();
    const submitResponse = await submitRoute(
      authedRequest("http://localhost/api/employee-app/leave/requests", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leave_type_id: leaveTypeId,
          start_date: day(1),
          end_date: day(1),
          reason: "ลากิจ",
        }),
      })
    );
    const { data: submitted } = await submitResponse.json();

    const response = await cancelRoute(
      authedRequest(`http://localhost/api/employee-app/leave/requests/${submitted.id}/cancel`, token, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: submitted.id }) }
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.status).toBe("cancelled");
  });
});
