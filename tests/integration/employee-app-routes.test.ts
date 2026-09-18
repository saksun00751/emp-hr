import { describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/employee-app/login/route";
import { POST as refreshRoute } from "@/app/api/employee-app/refresh/route";
import { POST as logoutRoute } from "@/app/api/employee-app/logout/route";
import { POST as changePasswordRoute } from "@/app/api/employee-app/change-password/route";
import { hashAppPassword, normalizePhoneToUsername } from "@/lib/employee-credentials";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Integration tests for the Employee App Route Handlers themselves — the
 * first of their kind in this repo (ticket 02 of the emp-app spec; no prior
 * art existed for app/api/ or lib/fuel-api-auth.ts). Kept thin on purpose:
 * these prove the HTTP contract (status codes, request/response shape) and
 * that `requireEmployeeApp`/login-issued tokens actually work end to end.
 * Deep business-rule assertions belong in tests/integration/employee-auth.test.ts
 * against the service layer, not duplicated here. Real local Supabase, no
 * mocking, same convention as the rest of tests/integration/.
 */

function uniquePhone(): string {
  return `0${Math.floor(Math.random() * 1_000_000_000)
    .toString()
    .padStart(9, "0")}`;
}

async function seedEmployee(phone: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const username = normalizePhoneToUsername(phone);
  const passwordHash = await hashAppPassword(password);

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({
      first_name: "ทดสอบ",
      last_name: "พนักงาน",
      app_username: username,
      app_password_hash: passwordHash,
      app_must_change_password: false,
    })
    .select("id")
    .single();

  if (personError || !person) {
    throw personError ?? new Error("Failed to seed test Person");
  }

  await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    start_date: "2026-01-01",
    status: "active",
  });

  return person.id as string;
}

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function authedJsonRequest(url: string, token: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

describe("POST /api/employee-app/login", () => {
  it("returns 200 with tokens for correct credentials", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee(phone, password);

    const response = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password })
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.access_token).toEqual(expect.any(String));
    expect(data.refresh_token).toEqual(expect.any(String));
    expect(data.must_change_password).toBe(false);
  });

  it("returns 401 with a generic error for wrong credentials", async () => {
    const phone = uniquePhone();
    await seedEmployee(phone, "correct-horse");

    const response = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password: "wrong" })
    );

    expect(response.status).toBe(401);
    const data = await response.json();
    expect(data.error.code).toBe("invalid_credentials");
  });

  it("returns 400 for a missing field", async () => {
    const response = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone: "0812345678" })
    );

    expect(response.status).toBe(400);
  });
});

describe("POST /api/employee-app/refresh", () => {
  it("returns 200 with a new token pair for a valid refresh token", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee(phone, password);
    const loginResponse = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password })
    );
    const { refresh_token } = await loginResponse.json();

    const response = await refreshRoute(
      jsonRequest("http://localhost/api/employee-app/refresh", { refresh_token })
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.access_token).toEqual(expect.any(String));
    expect(data.refresh_token).not.toBe(refresh_token);
  });

  it("returns 401 for an invalid refresh token", async () => {
    const response = await refreshRoute(
      jsonRequest("http://localhost/api/employee-app/refresh", {
        refresh_token: "not-a-real-token",
      })
    );

    expect(response.status).toBe(401);
    const data = await response.json();
    expect(data.error.code).toBe("invalid_refresh_token");
  });
});

describe("POST /api/employee-app/logout", () => {
  it("returns 204 and revokes the refresh token", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee(phone, password);
    const loginResponse = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password })
    );
    const { refresh_token } = await loginResponse.json();

    const logoutResponse = await logoutRoute(
      jsonRequest("http://localhost/api/employee-app/logout", { refresh_token })
    );
    expect(logoutResponse.status).toBe(204);

    const refreshAfterLogout = await refreshRoute(
      jsonRequest("http://localhost/api/employee-app/refresh", { refresh_token })
    );
    expect(refreshAfterLogout.status).toBe(401);
  });
});

describe("POST /api/employee-app/change-password", () => {
  it("returns 204 and clears must_change_password on the next login", async () => {
    const phone = uniquePhone();
    await seedEmployee(phone, "old-password");
    const loginResponse = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password: "old-password" })
    );
    const { access_token } = await loginResponse.json();

    const response = await changePasswordRoute(
      authedJsonRequest("http://localhost/api/employee-app/change-password", access_token, {
        new_password: "new-password-1",
      })
    );

    expect(response.status).toBe(204);
    const relogin = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password: "new-password-1" })
    );
    const { must_change_password } = await relogin.json();
    expect(must_change_password).toBe(false);
  });

  it("returns 401 with no Authorization header", async () => {
    const response = await changePasswordRoute(
      new Request("http://localhost/api/employee-app/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ new_password: "new-password-1" }),
      })
    );

    expect(response.status).toBe(401);
  });

  it("returns 422 for a password that's too short", async () => {
    const phone = uniquePhone();
    await seedEmployee(phone, "old-password");
    const loginResponse = await loginRoute(
      jsonRequest("http://localhost/api/employee-app/login", { phone, password: "old-password" })
    );
    const { access_token } = await loginResponse.json();

    const response = await changePasswordRoute(
      authedJsonRequest("http://localhost/api/employee-app/change-password", access_token, {
        new_password: "abc",
      })
    );

    expect(response.status).toBe(422);
    const { error } = await response.json();
    expect(error.code).toBe("invalid_password");
  });
});
