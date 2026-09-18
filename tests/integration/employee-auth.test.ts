import { describe, expect, it } from "vitest";
import {
  EmployeeAuthError,
  changePassword,
  login,
  logout,
  refresh,
} from "@/lib/employee-auth";
import { hashAppPassword, normalizePhoneToUsername } from "@/lib/employee-credentials";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import type { EmploymentStatus } from "@/lib/employees";

/**
 * Integration tests: Employee App login/refresh/logout (ADR-0009). Calls
 * lib/employee-auth.ts's service-layer functions directly against a real
 * local Supabase instance, no mocking — same convention as
 * tests/integration/employees.test.ts. Prerequisite: `supabase start` and
 * `.env.test.local` populated (including EMPLOYEE_APP_JWT_SECRET).
 */

/** A fresh 10-digit number each call, so App Credential username uniqueness never collides between tests. */
function uniquePhone(): string {
  return `0${Math.floor(Math.random() * 1_000_000_000)
    .toString()
    .padStart(9, "0")}`;
}

async function seedEmployee(options: {
  phone: string;
  password: string;
  status?: EmploymentStatus;
  mustChangePassword?: boolean;
}) {
  const admin = createServiceRoleSupabaseClient();
  const username = normalizePhoneToUsername(options.phone);
  const passwordHash = await hashAppPassword(options.password);

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({
      first_name: "ทดสอบ",
      last_name: "พนักงาน",
      app_username: username,
      app_password_hash: passwordHash,
      app_must_change_password: options.mustChangePassword ?? false,
    })
    .select("id")
    .single();

  if (personError || !person) {
    throw personError ?? new Error("Failed to seed test Person");
  }

  const { error: employmentError } = await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    start_date: "2026-01-01",
    status: options.status ?? "active",
  });

  if (employmentError) {
    throw employmentError;
  }

  return person.id as string;
}

describe("login", () => {
  it("succeeds with the correct phone and password, returning tokens", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password });

    const tokens = await login(phone, password);

    expect(tokens.accessToken).toEqual(expect.any(String));
    expect(tokens.refreshToken).toEqual(expect.any(String));
    expect(tokens.accessTokenExpiresIn).toBeGreaterThan(0);
    expect(tokens.mustChangePassword).toBe(false);
  });

  it("reports mustChangePassword when the Employee's credential requires it", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password, mustChangePassword: true });

    const tokens = await login(phone, password);

    expect(tokens.mustChangePassword).toBe(true);
  });

  it("rejects a wrong password with the generic error", async () => {
    const phone = uniquePhone();
    await seedEmployee({ phone, password: "correct-horse" });

    await expect(login(phone, "wrong-password")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("rejects an unknown phone number with the same generic error", async () => {
    await expect(login(uniquePhone(), "whatever")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("rejects a suspended Employee with the same generic error (no enumeration)", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password, status: "suspended" });

    await expect(login(phone, password)).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("rejects a terminated Employee with the same generic error", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password, status: "terminated" });

    await expect(login(phone, password)).rejects.toMatchObject({
      code: "invalid_credentials",
    });
  });

  it("allows a probation Employee to log in", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password, status: "probation" });

    await expect(login(phone, password)).resolves.toMatchObject({
      mustChangePassword: false,
    });
  });
});

describe("refresh", () => {
  it("exchanges a valid refresh token for a new access + refresh token pair", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password });
    const initial = await login(phone, password);

    const refreshed = await refresh(initial.refreshToken);

    expect(refreshed.accessToken).toEqual(expect.any(String));
    expect(refreshed.refreshToken).toEqual(expect.any(String));
    expect(refreshed.refreshToken).not.toBe(initial.refreshToken);
  });

  it("rotates the refresh token: the old value can't be used again", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password });
    const initial = await login(phone, password);

    await refresh(initial.refreshToken);

    await expect(refresh(initial.refreshToken)).rejects.toMatchObject({
      code: "invalid_refresh_token",
    });
  });

  it("rejects an unknown refresh token", async () => {
    await expect(refresh("not-a-real-token")).rejects.toMatchObject({
      code: "invalid_refresh_token",
    });
  });

  it("rejects a revoked refresh token", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password });
    const initial = await login(phone, password);

    await logout(initial.refreshToken);

    await expect(refresh(initial.refreshToken)).rejects.toMatchObject({
      code: "invalid_refresh_token",
    });
  });

  it("rejects a refresh token once the Employee's employment is suspended after login", async () => {
    const admin = createServiceRoleSupabaseClient();
    const phone = uniquePhone();
    const password = "correct-horse";
    const personId = await seedEmployee({ phone, password });
    const initial = await login(phone, password);

    await admin.from("employments").update({ status: "suspended" }).eq("person_id", personId);

    await expect(refresh(initial.refreshToken)).rejects.toMatchObject({
      code: "invalid_refresh_token",
    });
  });
});

describe("logout", () => {
  it("is a no-op (does not throw) for an unknown refresh token", async () => {
    await expect(logout("not-a-real-token")).resolves.toBeUndefined();
  });

  it("is idempotent: logging out twice does not throw", async () => {
    const phone = uniquePhone();
    const password = "correct-horse";
    await seedEmployee({ phone, password });
    const initial = await login(phone, password);

    await logout(initial.refreshToken);
    await expect(logout(initial.refreshToken)).resolves.toBeUndefined();
  });
});

describe("changePassword", () => {
  it("sets a new password and clears app_must_change_password", async () => {
    const phone = uniquePhone();
    const personId = await seedEmployee({ phone, password: "old-password", mustChangePassword: true });

    await changePassword(personId, "new-password-1");

    await expect(login(phone, "old-password")).rejects.toMatchObject({ code: "invalid_credentials" });
    const tokens = await login(phone, "new-password-1");
    expect(tokens.mustChangePassword).toBe(false);
  });

  it("rejects a password shorter than the minimum length", async () => {
    const personId = await seedEmployee({ phone: uniquePhone(), password: "old-password" });

    await expect(changePassword(personId, "abc")).rejects.toThrow();
  });
});
