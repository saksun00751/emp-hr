import { describe, expect, it } from "vitest";
import { GET as getRoute, PATCH as patchRoute } from "@/app/api/employee-app/profile/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Route Handler integration tests for Profile, reusing the pattern
 * established in ticket 02/04/05/06: mint a real Employee App Access
 * Token and invoke the handler directly with a constructed Request.
 */

async function seedPersonWithToken() {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error: personError } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน", personal_phone: "0812345678" })
    .select("id")
    .single();
  if (personError || !person) throw personError ?? new Error("Failed to seed Person");

  await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    start_date: "2026-01-01",
    status: "active",
  });

  const token = await signEmployeeAppAccessToken(person.id);
  return { personId: person.id as string, token };
}

function authedRequest(url: string, token: string, init: RequestInit = {}): Request {
  return new Request(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
}

describe("GET /api/employee-app/profile", () => {
  it("returns 200 with the Employee's own profile", async () => {
    const { token } = await seedPersonWithToken();

    const response = await getRoute(authedRequest("http://localhost/api/employee-app/profile", token));

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.name).toBe("ทดสอบ พนักงาน");
    expect(data.phone).toBe("0812345678");
  });

  it("returns 401 with no Authorization header", async () => {
    const response = await getRoute(new Request("http://localhost/api/employee-app/profile"));
    expect(response.status).toBe(401);
  });
});

describe("PATCH /api/employee-app/profile", () => {
  it("updates address fields", async () => {
    const { token } = await seedPersonWithToken();
    const form = new FormData();
    form.set("addressProvince", "เชียงใหม่");

    const response = await patchRoute(
      authedRequest("http://localhost/api/employee-app/profile", token, { method: "PATCH", body: form })
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.addressProvince).toBe("เชียงใหม่");
  });

  it("ignores name/position/phone even when present in the body", async () => {
    const { personId, token } = await seedPersonWithToken();
    const form = new FormData();
    form.set("name", "ชื่อปลอม");
    form.set("position", "ตำแหน่งปลอม");
    form.set("phone", "0999999999");
    form.set("addressProvince", "ภูเก็ต");

    const response = await patchRoute(
      authedRequest("http://localhost/api/employee-app/profile", token, { method: "PATCH", body: form })
    );

    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.name).toBe("ทดสอบ พนักงาน");
    expect(data.position).toBe("พนักงานทดสอบ");
    expect(data.phone).toBe("0812345678");
    expect(data.addressProvince).toBe("ภูเก็ต");

    const admin = createServiceRoleSupabaseClient();
    const { data: personRow } = await admin
      .from("people")
      .select("first_name, last_name, personal_phone")
      .eq("id", personId)
      .single();
    expect(personRow?.first_name).toBe("ทดสอบ");
    expect(personRow?.personal_phone).toBe("0812345678");
  });

  it("returns 400 for an emergency contact with an empty name", async () => {
    const { token } = await seedPersonWithToken();
    const form = new FormData();
    form.set("emergencyContactName", "");
    form.set("emergencyContactPhone", "0899999999");

    const response = await patchRoute(
      authedRequest("http://localhost/api/employee-app/profile", token, { method: "PATCH", body: form })
    );

    expect(response.status).toBe(400);
  });

  it("returns 400 (not 500) with a field-specific error for a non-image avatar", async () => {
    const { token } = await seedPersonWithToken();
    const form = new FormData();
    form.set("avatar", new File([new Uint8Array([1, 2, 3])], "resume.pdf", { type: "application/pdf" }));

    const response = await patchRoute(
      authedRequest("http://localhost/api/employee-app/profile", token, { method: "PATCH", body: form })
    );

    expect(response.status).toBe(400);
    const { error } = await response.json();
    expect(error.code).toBe("invalid_avatar");
    expect(error.field).toBe("avatar");
  });
});
