import { describe, expect, it } from "vitest";
import { POST as clockInRoute } from "@/app/api/employee-app/attendance/clock-in/route";
import { POST as clockOutRoute } from "@/app/api/employee-app/attendance/clock-out/route";
import { GET as todayRoute } from "@/app/api/employee-app/attendance/today/route";
import { GET as historyRoute } from "@/app/api/employee-app/attendance/history/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Route Handler integration tests for Attendance, reusing the pattern
 * established in tests/integration/employee-app-routes.test.ts (ticket 02):
 * mint a real Employee App Access Token and invoke the handler directly
 * with a constructed Request. Unlike login/refresh/logout, these routes
 * actually consume `requireEmployeeApp`, so this also covers the 401 path.
 */

const BANGKOK_OFFICE = { latitude: 13.7563, longitude: 100.5018 };

async function seedEmployeeWithWorksite() {
  const admin = createServiceRoleSupabaseClient();
  const { data: worksite, error: worksiteError } = await admin
    .from("worksites")
    .insert({
      name: `ไซต์งานทดสอบ ${crypto.randomUUID().slice(0, 8)}`,
      google_maps_url: `https://maps.google.com/@${BANGKOK_OFFICE.latitude},${BANGKOK_OFFICE.longitude},15z`,
      latitude: BANGKOK_OFFICE.latitude,
      longitude: BANGKOK_OFFICE.longitude,
      radius_meters: 100,
      enforce_radius: true,
    })
    .select("id")
    .single();
  if (worksiteError || !worksite) throw worksiteError ?? new Error("Failed to seed Worksite");

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();
  if (personError || !person) throw personError ?? new Error("Failed to seed Person");

  await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    start_date: "2026-01-01",
    status: "active",
    home_worksite_id: worksite.id,
  });

  const token = await signEmployeeAppAccessToken(person.id);
  return { personId: person.id as string, token, worksiteId: worksite.id as string };
}

function authedRequest(url: string, token: string, init: RequestInit = {}): Request {
  return new Request(url, {
    ...init,
    headers: { ...init.headers, authorization: `Bearer ${token}` },
  });
}

function jsonBody(body: unknown, token: string): Request {
  return authedRequest("http://localhost/api/employee-app/attendance/clock-in", token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/employee-app/attendance/clock-in", () => {
  it("returns 201 on success", async () => {
    const { token, worksiteId } = await seedEmployeeWithWorksite();

    const response = await clockInRoute(jsonBody({ ...BANGKOK_OFFICE, worksite_id: worksiteId }, token));

    expect(response.status).toBe(201);
    const { data } = await response.json();
    expect(data.clockOutAt).toBeNull();
  });

  it("returns 401 with no Authorization header", async () => {
    const request = new Request("http://localhost/api/employee-app/attendance/clock-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(BANGKOK_OFFICE),
    });

    const response = await clockInRoute(request);

    expect(response.status).toBe(401);
  });

  it("returns 400 for an out-of-range latitude, not an opaque 500", async () => {
    const { token } = await seedEmployeeWithWorksite();

    const response = await clockInRoute(jsonBody({ latitude: 999, longitude: 100.5018 }, token));

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("invalid_request");
  });

  it("returns 422 for an Employee with no Home Worksite", async () => {
    const admin = createServiceRoleSupabaseClient();
    const { data: person } = await admin
      .from("people")
      .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
      .select("id")
      .single();
    await admin.from("employments").insert({
      person_id: person!.id,
      position: "พนักงานทดสอบ",
      start_date: "2026-01-01",
      status: "active",
    });
    const token = await signEmployeeAppAccessToken(person!.id);

    const response = await clockInRoute(jsonBody(BANGKOK_OFFICE, token));

    expect(response.status).toBe(422);
    const { error } = await response.json();
    expect(error.code).toBe("worksite_required");
  });
});

describe("POST /api/employee-app/attendance/clock-out", () => {
  it("closes the open record", async () => {
    const { token, worksiteId } = await seedEmployeeWithWorksite();
    await clockInRoute(jsonBody({ ...BANGKOK_OFFICE, worksite_id: worksiteId }, token));

    const response = await clockOutRoute(
      authedRequest("http://localhost/api/employee-app/attendance/clock-out", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...BANGKOK_OFFICE, worksite_id: worksiteId }),
      })
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.clockOutAt).toEqual(expect.any(String));
  });
});

describe("GET /api/employee-app/attendance/today", () => {
  it("reflects clocked_in status after a clock-in", async () => {
    const { token, worksiteId } = await seedEmployeeWithWorksite();
    await clockInRoute(jsonBody({ ...BANGKOK_OFFICE, worksite_id: worksiteId }, token));

    const response = await todayRoute(
      authedRequest("http://localhost/api/employee-app/attendance/today", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.status).toBe("clocked_in");
  });
});

describe("GET /api/employee-app/attendance/history", () => {
  it("includes a completed clock-in/out pair", async () => {
    const { token, worksiteId } = await seedEmployeeWithWorksite();
    await clockInRoute(jsonBody({ ...BANGKOK_OFFICE, worksite_id: worksiteId }, token));
    await clockOutRoute(
      authedRequest("http://localhost/api/employee-app/attendance/clock-out", token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...BANGKOK_OFFICE, worksite_id: worksiteId }),
      })
    );

    const response = await historyRoute(
      authedRequest("http://localhost/api/employee-app/attendance/history", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.length).toBeGreaterThan(0);
    expect(data[0].clockOutAt).toEqual(expect.any(String));
  });
});
