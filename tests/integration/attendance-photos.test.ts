import { describe, expect, it } from "vitest";
import { POST as photosRoute } from "@/app/api/employee-app/attendance/photos/route";
import { POST as clockInRoute } from "@/app/api/employee-app/attendance/clock-in/route";
import { POST as clockOutRoute } from "@/app/api/employee-app/attendance/clock-out/route";
import { GET as todayRoute } from "@/app/api/employee-app/attendance/today/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Photo Clock In/Out: upload first, then clock in/out with the returned
 * path. Real local Supabase (DB + Storage), same route-handler pattern as
 * attendance-routes.test.ts.
 */

const OFFICE = { latitude: 13.7563, longitude: 100.5018 };

async function seedEmployee() {
  const admin = createServiceRoleSupabaseClient();
  const { data: worksite, error: wErr } = await admin
    .from("worksites")
    .insert({
      name: `ไซต์รูป ${crypto.randomUUID().slice(0, 8)}`,
      google_maps_url: `https://maps.google.com/@${OFFICE.latitude},${OFFICE.longitude},15z`,
      latitude: OFFICE.latitude,
      longitude: OFFICE.longitude,
      radius_meters: 100,
      enforce_radius: true,
    })
    .select("id")
    .single();
  if (wErr || !worksite) throw wErr ?? new Error("Failed to seed Worksite");
  const { data: person, error: pErr } = await admin.from("people").insert({ first_name: "ทดสอบ", last_name: "รูป" }).select("id").single();
  if (pErr || !person) throw pErr ?? new Error("Failed to seed Person");
  await admin.from("employments").insert({
    person_id: person.id, position: "ทดสอบ", start_date: "2026-01-01", status: "active", home_worksite_id: worksite.id,
  });
  return { personId: person.id as string, token: await signEmployeeAppAccessToken(person.id), worksiteId: worksite.id as string };
}

function auth(token: string, init: RequestInit = {}) {
  return { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } };
}

async function upload(token: string, file = new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], "face.jpg", { type: "image/jpeg" })) {
  const form = new FormData();
  form.append("photo", file);
  return photosRoute(new Request("http://localhost/api/employee-app/attendance/photos", auth(token, { method: "POST", body: form })));
}

function clock(route: typeof clockInRoute, token: string, body: Record<string, unknown>, worksiteId?: string) {
  return route(
    new Request("http://localhost/api/employee-app/attendance/clock", auth(token, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(worksiteId ? { ...body, worksite_id: worksiteId } : body),
    }))
  );
}

describe("POST /api/employee-app/attendance/photos", () => {
  it("uploads into the Employee's folder and returns a path and signed URL", async () => {
    const { personId, token } = await seedEmployee();

    const res = await upload(token);

    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.path).toMatch(new RegExp(`^${personId}/[0-9a-f-]{36}\\.jpg$`));
    expect(data.url).toMatch(/^https?:\/\/.+token=/);
  });

  it("rejects non-image files and missing photos", async () => {
    const { token } = await seedEmployee();
    expect((await upload(token, new File(["%PDF"], "x.pdf", { type: "application/pdf" }))).status).toBe(422);
    const empty = new FormData();
    const res = await photosRoute(new Request("http://localhost/x", auth(token, { method: "POST", body: empty })));
    expect(res.status).toBe(400);
  });

  it("returns 401 without a token", async () => {
    const form = new FormData();
    form.append("photo", new File([new Uint8Array([1])], "a.jpg", { type: "image/jpeg" }));
    expect((await photosRoute(new Request("http://localhost/x", { method: "POST", body: form }))).status).toBe(401);
  });
});

describe("clock-in / clock-out with photo_path", () => {
  it("stores the photo paths and returns signed photo URLs", async () => {
    const { personId, token, worksiteId } = await seedEmployee();
    const inPath = (await (await upload(token)).json()).data.path;

    const inRes = await clock(clockInRoute, token, { ...OFFICE, photo_path: inPath }, worksiteId);
    expect(inRes.status).toBe(201);
    expect((await inRes.json()).data.clockInPhotoUrl).toMatch(/token=/);

    const outPath = (await (await upload(token)).json()).data.path;
    const outRes = await clock(clockOutRoute, token, { ...OFFICE, photo_path: outPath }, worksiteId);
    expect(outRes.status).toBe(200);

    const today = await (await todayRoute(new Request("http://localhost/x", auth(token)))).json();
    expect(today.data.record.clockInPhotoUrl).toMatch(/token=/);
    expect(today.data.record.clockOutPhotoUrl).toMatch(/token=/);

    const { data: row } = await createServiceRoleSupabaseClient()
      .from("attendance_records").select("clock_in_photo_path, clock_out_photo_path").eq("person_id", personId).single();
    expect(row).toEqual({ clock_in_photo_path: inPath, clock_out_photo_path: outPath });
  });

  it("still works without a photo (older clients)", async () => {
    const { token, worksiteId } = await seedEmployee();
    const res = await clock(clockInRoute, token, OFFICE, worksiteId);
    expect(res.status).toBe(201);
    expect((await res.json()).data.clockInPhotoUrl).toBeNull();
  });

  it("rejects another Employee's photo and a path that was never uploaded", async () => {
    const other = await seedEmployee();
    const otherPath = (await (await upload(other.token)).json()).data.path;
    const { personId, token, worksiteId } = await seedEmployee();

    const stolen = await clock(clockInRoute, token, { ...OFFICE, photo_path: otherPath }, worksiteId);
    expect(stolen.status).toBe(422);
    expect((await stolen.json()).error.code).toBe("photo_not_found");

    const fake = await clock(clockInRoute, token, { ...OFFICE, photo_path: `${personId}/${crypto.randomUUID()}.jpg` });
    expect(fake.status).toBe(422);

    const { data } = await createServiceRoleSupabaseClient().from("attendance_records").select("id").eq("person_id", personId);
    expect(data).toEqual([]); // nothing recorded
  });

  it("rejects a non-string photo_path", async () => {
    const { token, worksiteId } = await seedEmployee();
    expect((await clock(clockInRoute, token, { ...OFFICE, photo_path: 42 }, worksiteId)).status).toBe(400);
  });
});
