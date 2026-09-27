import { describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import {
  EMPLOYEE_APP_JWT_AUDIENCE,
  EMPLOYEE_APP_JWT_ISSUER,
  EmployeeAppAuthError,
  requireEmployeeApp,
  signEmployeeAppAccessToken,
} from "@/lib/employee-app-auth";

/**
 * Unit tests: sign/verify round trip for the Employee App Access Token
 * (ADR-0009). No database involved — mirrors the "pure logic, no I/O"
 * split used elsewhere (e.g. tests/unit/employee-credentials.test.ts) for
 * the parts of this module that don't need a real Supabase instance.
 */

const PERSON_ID = "11111111-1111-4111-8111-111111111111";

function requestWithBearer(token: string): Request {
  return new Request("http://localhost/api/employee-app/attendance/today", {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe("signEmployeeAppAccessToken / requireEmployeeApp", () => {
  it("round-trips: a signed token verifies back to the same person_id", async () => {
    const token = await signEmployeeAppAccessToken(PERSON_ID);
    const personId = await requireEmployeeApp(requestWithBearer(token));
    expect(personId).toBe(PERSON_ID);
  });

  it("throws missing_token when there is no Authorization header", async () => {
    const request = new Request("http://localhost/api/employee-app/attendance/today");
    await expect(requireEmployeeApp(request)).rejects.toMatchObject({
      code: "missing_token",
    });
  });

  it("throws invalid_token for a malformed token", async () => {
    await expect(requireEmployeeApp(requestWithBearer("not-a-jwt"))).rejects.toBeInstanceOf(
      EmployeeAppAuthError
    );
  });

  it("throws invalid_token for a token signed with the wrong secret", async () => {
    const wrongSecret = new TextEncoder().encode("a-different-secret-entirely-not-configured");
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(PERSON_ID)
      .setIssuer(EMPLOYEE_APP_JWT_ISSUER)
      .setAudience(EMPLOYEE_APP_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(wrongSecret);

    await expect(requireEmployeeApp(requestWithBearer(token))).rejects.toMatchObject({
      code: "invalid_token",
    });
  });

  it("throws invalid_token for an expired token", async () => {
    const secret = new TextEncoder().encode(process.env.EMPLOYEE_APP_JWT_SECRET);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(PERSON_ID)
      .setIssuer(EMPLOYEE_APP_JWT_ISSUER)
      .setAudience(EMPLOYEE_APP_JWT_AUDIENCE)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1800)
      .sign(secret);

    await expect(requireEmployeeApp(requestWithBearer(token))).rejects.toMatchObject({
      code: "invalid_token",
    });
  });

  it("throws invalid_token for a token with the wrong audience", async () => {
    const secret = new TextEncoder().encode(process.env.EMPLOYEE_APP_JWT_SECRET);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(PERSON_ID)
      .setIssuer(EMPLOYEE_APP_JWT_ISSUER)
      .setAudience("some-other-app")
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(secret);

    await expect(requireEmployeeApp(requestWithBearer(token))).rejects.toMatchObject({
      code: "invalid_token",
    });
  });

  it("throws invalid_subject when the token's sub is not a UUID", async () => {
    const secret = new TextEncoder().encode(process.env.EMPLOYEE_APP_JWT_SECRET);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("not-a-uuid")
      .setIssuer(EMPLOYEE_APP_JWT_ISSUER)
      .setAudience(EMPLOYEE_APP_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(secret);

    await expect(requireEmployeeApp(requestWithBearer(token))).rejects.toMatchObject({
      code: "invalid_subject",
    });
  });
});
