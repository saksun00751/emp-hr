import { describe, expect, it } from "vitest";
import { GET as listRoute } from "@/app/api/employee-app/payslips/route";
import { GET as downloadRoute } from "@/app/api/employee-app/payslips/[id]/download/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { upload } from "@/lib/payslips";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Route Handler integration tests for Payslips, reusing the pattern
 * established in ticket 02/04/05: mint a real Employee App Access Token
 * and invoke the handler directly with a constructed Request.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedOwnerClient() {
  const admin = createServiceRoleSupabaseClient();
  const username = uniqueUsername("owner");
  const password = "Owner-Password-1";
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Owner");
  }
  await admin.from("profiles").insert({ id: userData.user.id, username, role: "owner" });
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedPersonWithToken() {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();
  if (error || !person) throw error ?? new Error("Failed to seed Person");
  const token = await signEmployeeAppAccessToken(person.id);
  return { personId: person.id as string, token };
}

function makePdf(): File {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "payslip.pdf", { type: "application/pdf" });
}

function authedRequest(url: string, token: string): Request {
  return new Request(url, { headers: { authorization: `Bearer ${token}` } });
}

describe("GET /api/employee-app/payslips", () => {
  it("returns 200 with the Employee's own Payslips", async () => {
    const ownerClient = await seedOwnerClient();
    const { personId, token } = await seedPersonWithToken();
    await upload(ownerClient, personId, "2026-09-01", makePdf());

    const response = await listRoute(
      authedRequest("http://localhost/api/employee-app/payslips", token)
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toEqual([expect.objectContaining({ payPeriod: "2026-09-01" })]);
  });

  it("returns 401 with no Authorization header", async () => {
    const response = await listRoute(new Request("http://localhost/api/employee-app/payslips"));
    expect(response.status).toBe(401);
  });
});

describe("GET /api/employee-app/payslips/:id/download", () => {
  it("returns 200 with a download url for the Employee's own Payslip", async () => {
    const ownerClient = await seedOwnerClient();
    const { personId, token } = await seedPersonWithToken();
    const payslip = await upload(ownerClient, personId, "2026-09-01", makePdf());

    const response = await downloadRoute(
      authedRequest(`http://localhost/api/employee-app/payslips/${payslip.id}/download`, token),
      { params: Promise.resolve({ id: payslip.id }) }
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.url).toMatch(/^https?:\/\//);
  });

  it("returns 404 for another Employee's Payslip", async () => {
    const ownerClient = await seedOwnerClient();
    const owner = await seedPersonWithToken();
    const other = await seedPersonWithToken();
    const payslip = await upload(ownerClient, owner.personId, "2026-09-01", makePdf());

    const response = await downloadRoute(
      authedRequest(`http://localhost/api/employee-app/payslips/${payslip.id}/download`, other.token),
      { params: Promise.resolve({ id: payslip.id }) }
    );

    expect(response.status).toBe(404);
  });
});
