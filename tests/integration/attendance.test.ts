import { describe, expect, it } from "vitest";
import {
  AttendanceError,
  clockIn,
  clockOut,
  getHistory,
  getTodayStatus,
} from "@/lib/attendance";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Integration tests: Attendance (Clock In/Out) service layer. Real local
 * Supabase, no mocking, same convention as tests/integration/employees.test.ts.
 */

const BANGKOK_OFFICE = { latitude: 13.7563, longitude: 100.5018 };
// ~1.1km away — well outside a 100m radius, close enough to still resolve on a map.
const FAR_AWAY = { latitude: 13.7663, longitude: 100.5018 };

async function seedWorksite(options: { radiusMeters?: number; enforceRadius?: boolean } = {}) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("worksites")
    .insert({
      name: `ไซต์งานทดสอบ ${crypto.randomUUID().slice(0, 8)}`,
      google_maps_url: `https://maps.google.com/@${BANGKOK_OFFICE.latitude},${BANGKOK_OFFICE.longitude},15z`,
      latitude: BANGKOK_OFFICE.latitude,
      longitude: BANGKOK_OFFICE.longitude,
      radius_meters: options.radiusMeters ?? 100,
      enforce_radius: options.enforceRadius ?? true,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw error ?? new Error("Failed to seed test Worksite");
  }
  return data.id as string;
}

async function seedEmployeeWithWorksite(
  options: { radiusMeters?: number; enforceRadius?: boolean; noWorksite?: boolean } = {}
) {
  const admin = createServiceRoleSupabaseClient();
  const worksiteId = options.noWorksite ? null : await seedWorksite(options);

  const { data: person, error: personError } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();

  if (personError || !person) {
    throw personError ?? new Error("Failed to seed test Person");
  }

  const { error: employmentError } = await admin.from("employments").insert({
    person_id: person.id,
    position: "พนักงานทดสอบ",
    start_date: "2026-01-01",
    status: "active",
    home_worksite_id: worksiteId,
  });

  if (employmentError) {
    throw employmentError;
  }

  return { personId: person.id as string, worksiteId };
}

describe("clockIn", () => {
  it("succeeds inside the selected Worksite's radius", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();

    const record = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    expect(record.clockInAt).toEqual(expect.any(String));
    expect(record.clockOutAt).toBeNull();
  });

  it("includes the selected Worksite's id and name on the record", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();

    const record = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    expect(record.worksiteId).toBe(worksiteId);
    expect(record.worksiteName.length).toBeGreaterThan(0);
  });

  it("rejects with worksite_required when no Worksite is selected", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite({ noWorksite: true });

    await expect(clockIn(personId, BANGKOK_OFFICE, null, worksiteId)).rejects.toMatchObject({
      code: "worksite_required",
    });
  });

  it("rejects with out_of_radius when outside the radius and enforce_radius is true", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite({ radiusMeters: 100, enforceRadius: true });

    await expect(clockIn(personId, FAR_AWAY, null, worksiteId)).rejects.toMatchObject({
      code: "out_of_radius",
    });
  });

  it("includes the distance in the out_of_radius error message", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite({ radiusMeters: 100, enforceRadius: true });

    await expect(clockIn(personId, FAR_AWAY, null, worksiteId)).rejects.toThrow(/เมตร/);
  });

  it("accepts (but flags) an out-of-radius clock-in when enforce_radius is false", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite({ radiusMeters: 100, enforceRadius: false });

    const record = await clockIn(personId, FAR_AWAY, null, worksiteId);

    expect(record.clockInAt).toEqual(expect.any(String));

    const admin = createServiceRoleSupabaseClient();
    const { data } = await admin
      .from("attendance_records")
      .select("clock_in_within_radius")
      .eq("id", record.id)
      .single();
    expect(data?.clock_in_within_radius).toBe(false);
  });

  it("rejects a second clock-in while one is already open", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    await expect(clockIn(personId, BANGKOK_OFFICE, null, worksiteId)).rejects.toMatchObject({
      code: "already_clocked_in",
    });
  });

  it("allows a new clock-in after the previous one is clocked out", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    await clockOut(personId, BANGKOK_OFFICE, null, worksiteId);

    await expect(clockIn(personId, BANGKOK_OFFICE, null, worksiteId)).resolves.toMatchObject({
      clockOutAt: null,
    });
  });
});

describe("clockOut", () => {
  it("closes the open record", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    const opened = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    const closed = await clockOut(personId, BANGKOK_OFFICE, null, worksiteId);

    expect(closed.id).toBe(opened.id);
    expect(closed.clockOutAt).toEqual(expect.any(String));
  });

  it("ignores a record left open on an earlier day: no clock-out, and today starts fresh", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    const old = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    const admin = createServiceRoleSupabaseClient();
    await admin.from("attendance_records").update({ work_date: "2020-01-01", clock_in_at: "2020-01-01T01:00:00Z" }).eq("id", old.id);

    await expect(getTodayStatus(personId)).resolves.toEqual({ status: "not_clocked_in" });
    await expect(clockOut(personId, BANGKOK_OFFICE, null, worksiteId)).rejects.toMatchObject({ code: "not_clocked_in" });

    const today = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    const closed = await clockOut(personId, BANGKOK_OFFICE, null, worksiteId);
    expect(closed.id).toBe(today.id);
    const { data } = await admin.from("attendance_records").select("clock_out_at").eq("id", old.id).single();
    expect(data?.clock_out_at).toBeNull();
  });

  it("still lets a later missed day be approved while an older record is left open", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    const old = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    const admin = createServiceRoleSupabaseClient();
    await admin.from("attendance_records").update({ work_date: "2020-01-01", clock_in_at: "2020-01-01T01:00:00Z" }).eq("id", old.id);
    const { data: request, error } = await admin
      .from("attendance_correction_requests")
      .insert({ person_id: personId, worksite_id: worksiteId, work_date: "2020-01-03", kind: "clock_in", photo_path: "x", reason: "ทดสอบ", client_request_id: crypto.randomUUID() })
      .select("id")
      .single();
    expect(error).toBeNull();

    const decided = await admin.rpc("decide_attendance_correction", {
      p_request_id: request!.id, p_decision: "approved", p_decided_by: null, p_note: null,
      p_clock_in_at: "2020-01-03T01:00:00Z", p_clock_out_at: "2020-01-03T10:00:00Z",
    });

    expect(decided.error).toBeNull();
  });

  it("rejects with not_clocked_in when there is no open record", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();

    await expect(clockOut(personId, BANGKOK_OFFICE, null, worksiteId)).rejects.toMatchObject({
      code: "not_clocked_in",
    });
  });

  it("rejects with out_of_radius when outside the radius and enforce_radius is true", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite({ radiusMeters: 100, enforceRadius: true });
    await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    await expect(clockOut(personId, FAR_AWAY, null, worksiteId)).rejects.toMatchObject({
      code: "out_of_radius",
    });
  });
});

describe("getTodayStatus", () => {
  it("reports not_clocked_in when there is no record", async () => {
    const { personId } = await seedEmployeeWithWorksite();

    await expect(getTodayStatus(personId)).resolves.toMatchObject({
      status: "not_clocked_in",
    });
  });

  it("reports clocked_in after a clock-in", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);

    await expect(getTodayStatus(personId)).resolves.toMatchObject({
      status: "clocked_in",
    });
  });

  it("reports clocked_out after a clock-out", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    await clockOut(personId, BANGKOK_OFFICE, null, worksiteId);

    await expect(getTodayStatus(personId)).resolves.toMatchObject({
      status: "clocked_out",
    });
  });
});

describe("getHistory", () => {
  it("includes past clock-in/out records", async () => {
    const { personId, worksiteId } = await seedEmployeeWithWorksite();
    const record = await clockIn(personId, BANGKOK_OFFICE, null, worksiteId);
    await clockOut(personId, BANGKOK_OFFICE, null, worksiteId);

    const history = await getHistory(personId);

    const found = history.find((r) => r.id === record.id);
    expect(found).toBeDefined();
    expect(found?.worksiteName.length).toBeGreaterThan(0);
  });

  it("returns an empty list for an Employee with no attendance yet", async () => {
    const { personId } = await seedEmployeeWithWorksite();

    await expect(getHistory(personId)).resolves.toEqual([]);
  });
});
