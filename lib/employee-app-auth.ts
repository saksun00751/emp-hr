import { SignJWT, jwtVerify } from "jose";
import { getEmployeeAppJwtSecret } from "./supabase/env";

/**
 * Employee App Access Token issuance/verification (ADR-0009, CONTEXT.md).
 * Distinct from `lib/fuel-api-auth.ts`'s `requireFuelEmployee`: the Fuel API
 * only ever verifies a token signed elsewhere (RS256, public key only,
 * ADR-0006), while this system both signs and verifies Employee App Access
 * Tokens itself (HS256, a single shared secret) since there is no external
 * signer for this domain — the Employee App Credential's bcrypt hash never
 * leaves this system (ADR-0004).
 */

export const EMPLOYEE_APP_JWT_ISSUER = "emp-hr";
export const EMPLOYEE_APP_JWT_AUDIENCE = "emp-app";

/** 30 minutes — within the ticket's specified 15-60 minute range. */
export const ACCESS_TOKEN_TTL_SECONDS = 30 * 60;

export class EmployeeAppAuthError extends Error {
  constructor(public readonly code: string) {
    super("Invalid Employee App credentials");
    this.name = "EmployeeAppAuthError";
  }
}

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(getEmployeeAppJwtSecret());
}

/** Mints an Employee App Access Token identifying the Employee by their immutable `person_id`. */
export async function signEmployeeAppAccessToken(personId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(personId)
    .setIssuer(EMPLOYEE_APP_JWT_ISSUER)
    .setAudience(EMPLOYEE_APP_JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(getSecretKey());
}

/**
 * Verifies an Employee App Access Token's `Authorization: Bearer` header and
 * returns the Employee's `person_id`. Every Employee App Route Handler
 * (attendance, leave, payslips, profile — everything except Fueling) should
 * call this first and never trust an identity claim from the request body.
 */
export async function requireEmployeeApp(request: Request): Promise<string> {
  const header = request.headers.get("authorization");
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new EmployeeAppAuthError("missing_token");

  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
      issuer: EMPLOYEE_APP_JWT_ISSUER,
      audience: EMPLOYEE_APP_JWT_AUDIENCE,
    });
    if (typeof payload.sub !== "string" || !/^[0-9a-f-]{36}$/i.test(payload.sub)) {
      throw new EmployeeAppAuthError("invalid_subject");
    }
    return payload.sub;
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) throw error;
    throw new EmployeeAppAuthError("invalid_token");
  }
}
