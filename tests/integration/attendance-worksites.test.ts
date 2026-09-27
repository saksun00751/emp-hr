import { describe, expect, it } from "vitest";
import { GET as worksitesRoute } from "@/app/api/employee-app/attendance/worksites/route";
import { POST as clockInRoute } from "@/app/api/employee-app/attendance/clock-in/route";
import { POST as clockOutRoute } from "@/app/api/employee-app/attendance/clock-out/route";
import { clockIn } from "@/lib/attendance";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Employee-selected Worksite at Clock In: GET /attendance/worksites lists
 * active sites (Home first), and clock-in geofences against the chosen one.
 */

const OFFICE = { latitude: 13.7563, longitude: 100.5018 };
const CHIANG_RAI = { latitude: 19.8929916, longitude: 99.8708067 };

async function seedWorksite(at: { latitude: number; longitude: number }, opts: { active?: boolean; enforce?: boolean } = {}) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("worksites")
    .insert({
      name: `ไซต์ ${crypto.randomUUID().slice(0, 8)}`,
      google_maps_url: `https://maps.google.com/@${at.latitude},${at.longitude},15z`,
      latitude: at.latitude,
      longitude: at.longitude,
      radius_meters: 200,
      enforce_radius: opts.enforce ?? true,
      is_active: opts.active ?? true,
    })
    .select("id, name")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed Worksite");
  return data as { id: string; name: string };
}

async function seedEmployee(homeWorksiteId: string | null) {
  const admin = createServiceRoleSupabaseClient();
  const { data: person, error } = await admin.from("people").insert({ first_name: "ทดสอบ", last_name: "เลือกไซต์" }).select("id").single();
  if (error || !person) throw error ?? new Error("Failed to seed Person");
  await admin.from("employments").insert({
    person_id: person.id, position: "ทดสอบ", start_date: "2026-01-01", status: "active", home_worksite_id: homeWorksiteId,
  });
  return { personId: person.id as string, token: await signEmployeeAppAccessToken(person.id) };
}

function post(route: typeof clockInRoute, token: string, body: unknown) {
  return route(
    new Request("http://localhost/x", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );
}

describe("GET /api/employee-app/attendance/worksites", () => {
  it("lists active sites only, with the Home Worksite first and flagged", async () => {
    const home = await seedWorksite(OFFICE);
    const other = await seedWorksite(CHIANG_RAI);
    const retired = await seedWorksite(CHIANG_RAI, { active: false });
    const { token } = await seedEmployee(home.id);

    const res = await worksitesRoute(new Request("http://localhost/x", { headers: { authorization: `Bearer ${token}` } }));

    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data[0]).toMatchObject({ id: home.id, isHome: true, radiusM: 200, enforceRadius: true, latitude: OFFICE.latitude });
    expect(data.some((w: { id: string }) => w.id === other.id)).toBe(true);
    expect(data.some((w: { id: string }) => w.id === retired.id)).toBe(false);
    expect(data.filter((w: { isHome: boolean }) => w.isHome)).toHaveLength(1);
  });

  it("works for an Employee without a Home Worksite", async () => {
    const { token } = await seedEmployee(null);
    const res = await worksitesRoute(new Request("http://localhost/x", { headers: { authorization: `Bearer ${token}` } }));
    const { data } = await res.json();
    expect(data.every((w: { isHome: boolean }) => !w.isHome)).toBe(true);
  });

  it("returns 401 without a token", async () => {
    expect((await worksitesRoute(new Request("http://localhost/x"))).status).toBe(401);
  });
});

describe("clock-in at a selected Worksite", () => {
  it("clocks in at a site that is not the Home Worksite, and clocks out against it", async () => {
    const home = await seedWorksite(OFFICE);
    const chosen = await seedWorksite(CHIANG_RAI);
    const { token } = await seedEmployee(home.id);

    const inRes = await post(clockInRoute, token, { ...CHIANG_RAI, worksite_id: chosen.id });
    expect(inRes.status).toBe(201);
    expect((await inRes.json()).data).toMatchObject({ worksiteId: chosen.id, worksiteName: chosen.name });

    const outRes = await post(clockOutRoute, token, { ...CHIANG_RAI, worksite_id: chosen.id });
    expect(outRes.status).toBe(200);
    expect((await outRes.json()).data).toMatchObject({ clockOutWorksiteId: chosen.id, clockOutWorksiteName: chosen.name });
  });

  it("clocks out at a different site than clock-in, geofenced against the clock-out site", async () => {
    const start = await seedWorksite(OFFICE);
    const finish = await seedWorksite(CHIANG_RAI, { enforce: true });
    const { personId, token } = await seedEmployee(start.id);
    expect((await post(clockInRoute, token, { ...OFFICE, worksite_id: start.id })).status).toBe(201);

    // Still standing at the start site but claiming the finish site → rejected.
    const wrong = await post(clockOutRoute, token, { ...OFFICE, worksite_id: finish.id });
    expect(wrong.status).toBe(422);
    expect((await wrong.json()).error.code).toBe("out_of_radius");

    const ok = await post(clockOutRoute, token, { ...CHIANG_RAI, worksite_id: finish.id });
    expect(ok.status).toBe(200);
    const { data } = await ok.json();
    expect(data).toMatchObject({ worksiteId: start.id, clockOutWorksiteId: finish.id, clockOutWorksiteName: finish.name });

    const { data: row } = await createServiceRoleSupabaseClient()
      .from("attendance_records").select("worksite_id, clock_out_worksite_id").eq("person_id", personId).single();
    expect(row).toEqual({ worksite_id: start.id, clock_out_worksite_id: finish.id });
  });

  it("requires a worksite at clock-out", async () => {
    const site = await seedWorksite(OFFICE);
    const { token } = await seedEmployee(site.id);
    await post(clockInRoute, token, { ...OFFICE, worksite_id: site.id });

    const res = await post(clockOutRoute, token, OFFICE);
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("worksite_required");
  });

  it("geofences against the selected site, not the Home Worksite", async () => {
    const home = await seedWorksite(OFFICE);
    const chosen = await seedWorksite(CHIANG_RAI, { enforce: true });
    const { personId } = await seedEmployee(home.id);

    // Standing at Home, but claiming the Chiang Rai site → out of radius.
    await expect(clockIn(personId, OFFICE, null, chosen.id)).rejects.toMatchObject({ code: "out_of_radius" });
  });

  it("rejects a missing, retired, or unknown worksite_id", async () => {
    const retired = await seedWorksite(OFFICE, { active: false });
    const { token } = await seedEmployee(null);

    const missing = await post(clockInRoute, token, OFFICE);
    expect(missing.status).toBe(422);
    expect((await missing.json()).error.code).toBe("worksite_required");

    for (const id of [retired.id, crypto.randomUUID(), "not-a-uuid"]) {
      const res = await post(clockInRoute, token, { ...OFFICE, worksite_id: id });
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("worksite_not_found");
    }

    const badType = await post(clockInRoute, token, { ...OFFICE, worksite_id: 7 });
    expect(badType.status).toBe(400);
  });
});
