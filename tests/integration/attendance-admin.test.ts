import { describe, expect, it } from "vitest";
import {
  PermissionDeniedError,
  deleteAttendanceRecord,
  listAttendance,
  listAttendanceFilterOptions,
  normalizeAttendanceFilter,
  updateAttendanceRecord,
} from "@/lib/attendance-admin";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Integration tests: admin attendance list. Real local Supabase, no
 * mocking — same conventions as attendance.test.ts / leave.test.ts.
 */

function unique(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function signedIn(role: "owner" | "admin") {
  const admin = createServiceRoleSupabaseClient();
  const username = unique(role);
  const { data, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password: "Sup3r-Secret!",
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("Failed to create account");
  const { error: profileError } = await admin.from("profiles").insert({ id: data.user.id, username, role });
  if (profileError) throw profileError;
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, "Sup3r-Secret!", supabase);
  return supabase;
}

async function seedWorksite() {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("worksites")
    .insert({ name: unique("ไซต์"), google_maps_url: "https://www.google.com/maps/@13.75,100.5,15z", latitude: 13.75, longitude: 100.5, radius_meters: 200 })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed Worksite");
  return data.id as string;
}

async function seedPerson(lastName = unique("เข้างาน")) {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin.from("people").insert({ first_name: "ทดสอบ", last_name: lastName }).select("id").single();
  if (error || !data) throw error ?? new Error("Failed to seed Person");
  const { error: e2 } = await admin.from("employments").insert({ person_id: data.id, position: "ทดสอบ", start_date: "2026-01-01", status: "active" });
  if (e2) throw e2;
  return data.id as string;
}

async function seedRecord(personId: string, worksiteId: string, workDate: string, opts: { open?: boolean; outOfRadius?: boolean } = {}): Promise<string> {
  const admin = createServiceRoleSupabaseClient();
  const inAt = `${workDate}T01:00:00Z`;
  const { data, error } = await admin.from("attendance_records").insert({
    person_id: personId,
    worksite_id: worksiteId,
    work_date: workDate,
    clock_in_at: inAt,
    clock_in_latitude: 13.75,
    clock_in_longitude: 100.5,
    clock_in_within_radius: !opts.outOfRadius,
    ...(opts.open
      ? {}
      : { clock_out_at: `${workDate}T10:00:00Z`, clock_out_latitude: 13.75, clock_out_longitude: 100.5, clock_out_within_radius: true }),
  }).select("id").single();
  if (error) throw error;
  return data!.id as string;
}

describe("listAttendance", () => {
  it("returns records in range with employee and worksite names, newest first", async () => {
    const supabase = await signedIn("owner");
    const worksiteId = await seedWorksite();
    const lastName = unique("เรียง");
    const personId = await seedPerson(lastName);
    await seedRecord(personId, worksiteId, "2026-08-01");
    await seedRecord(personId, worksiteId, "2026-08-03");
    await seedRecord(personId, worksiteId, "2026-09-15"); // outside range

    const { rows, truncated } = await listAttendance(
      supabase,
      normalizeAttendanceFilter({ from: "2026-08-01", to: "2026-08-31", person: personId }, "2026-09-23")
    );

    expect(truncated).toBe(false);
    expect(rows.map((r) => r.workDate)).toEqual(["2026-08-03", "2026-08-01"]);
    expect(rows[0]).toMatchObject({ personName: `ทดสอบ ${lastName}`, worksiteId, workedMinutes: 540 });
    expect(rows[0].worksiteName.length).toBeGreaterThan(0);
  });

  it("filters open and out-of-radius records", async () => {
    const supabase = await signedIn("owner");
    const worksiteId = await seedWorksite();
    const personA = await seedPerson();
    const personB = await seedPerson();
    await seedRecord(personA, worksiteId, "2026-07-10", { outOfRadius: true });
    await seedRecord(personB, worksiteId, "2026-07-10", { open: true });

    const base = { from: "2026-07-10", to: "2026-07-10", worksite: worksiteId };
    const open = await listAttendance(supabase, normalizeAttendanceFilter({ ...base, status: "open" }, "2026-09-23"));
    const out = await listAttendance(supabase, normalizeAttendanceFilter({ ...base, status: "out_of_radius" }, "2026-09-23"));
    const closed = await listAttendance(supabase, normalizeAttendanceFilter({ ...base, status: "closed" }, "2026-09-23"));

    expect(open.rows.map((r) => r.personId)).toEqual([personB]);
    expect(open.rows[0].workedMinutes).toBeNull();
    expect(out.rows.map((r) => r.personId)).toEqual([personA]);
    expect(closed.rows.map((r) => r.personId)).toEqual([personA]);
  });

  it("denies an Admin without employees:read", async () => {
    const supabase = await signedIn("admin");
    await expect(listAttendance(supabase, normalizeAttendanceFilter({}, "2026-09-23"))).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(listAttendanceFilterOptions(supabase)).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("listAttendanceFilterOptions", () => {
  it("lists employees and worksites for the dropdowns", async () => {
    const supabase = await signedIn("owner");
    const worksiteId = await seedWorksite();
    const lastName = unique("ตัวเลือก");
    const personId = await seedPerson(lastName);

    const options = await listAttendanceFilterOptions(supabase);

    expect(options.employees).toContainEqual({ id: personId, name: `ทดสอบ ${lastName}` });
    expect(options.worksites.some((w) => w.id === worksiteId)).toBe(true);
  });
});

async function readRecord(id: string) {
  const { data } = await createServiceRoleSupabaseClient().from("attendance_records").select("*").eq("id", id).maybeSingle();
  return data;
}

describe("updateAttendanceRecord", () => {
  it("corrects times, recomputes the work date and keeps GPS evidence", async () => {
    const supabase = await signedIn("owner");
    const id = await seedRecord(await seedPerson(), await seedWorksite(), "2026-06-10");

    await updateAttendanceRecord(supabase, id, { clockIn: "2026-06-11T07:30", clockOut: "2026-06-11T16:45" });

    const row = await readRecord(id);
    expect(row).toMatchObject({ work_date: "2026-06-11", clock_out_latitude: 13.75, clock_out_within_radius: true });
    expect(new Date(row!.clock_in_at).toISOString()).toBe("2026-06-11T00:30:00.000Z");
    expect(new Date(row!.clock_out_at).toISOString()).toBe("2026-06-11T09:45:00.000Z");
  });

  it("closes a forgotten clock-out using the clock-in position", async () => {
    const supabase = await signedIn("owner");
    const id = await seedRecord(await seedPerson(), await seedWorksite(), "2026-06-12", { open: true, outOfRadius: true });

    await updateAttendanceRecord(supabase, id, { clockIn: "2026-06-12T08:00", clockOut: "2026-06-12T17:00" });

    expect(await readRecord(id)).toMatchObject({ clock_out_latitude: 13.75, clock_out_longitude: 100.5, clock_out_within_radius: false });
  });

  it("refuses to re-open a closed record", async () => {
    const supabase = await signedIn("owner");
    const id = await seedRecord(await seedPerson(), await seedWorksite(), "2026-06-13");
    await expect(updateAttendanceRecord(supabase, id, { clockIn: "2026-06-13T08:00", clockOut: null })).rejects.toThrow("เลิกงานแล้ว");
  });
});

describe("deleteAttendanceRecord", () => {
  it("deletes the record", async () => {
    const supabase = await signedIn("owner");
    const id = await seedRecord(await seedPerson(), await seedWorksite(), "2026-06-14");

    await deleteAttendanceRecord(supabase, id);

    expect(await readRecord(id)).toBeNull();
  });

  it("requires employees:update / employees:delete", async () => {
    const supabase = await signedIn("admin");
    const id = await seedRecord(await seedPerson(), await seedWorksite(), "2026-06-15");

    await expect(updateAttendanceRecord(supabase, id, { clockIn: "2026-06-15T08:00", clockOut: "2026-06-15T17:00" })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(deleteAttendanceRecord(supabase, id)).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(await readRecord(id)).not.toBeNull();
  });
});
