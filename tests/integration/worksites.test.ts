import { describe, expect, it } from "vitest";
import {
  createWorksite,
  getWorksite,
  listWorksites,
  retireWorksite,
  updateWorksite,
  type CreateWorksiteInput,
} from "@/lib/worksites";
import { PermissionDeniedError, setPermissionGrant } from "@/lib/permissions";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Worksites spec (grill, 2026-09-17; CONTEXT.md: Worksite): integration
 * tests for lib/worksites.ts against a real local Supabase instance, no
 * mocking — same pattern as tests/integration/vehicles.test.ts.
 * Prerequisite: `supabase start`.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

const VALID_URL = "https://www.google.com/maps/search/?api=1&query=13.7563,100.5018";

async function seedOwner(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) throw createUserError ?? new Error("Failed to create test Owner");
  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "owner",
  });
  if (profileError) throw profileError;
  return userData.user.id;
}

async function seedAdmin(username: string, password: string) {
  const admin = createServiceRoleSupabaseClient();
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) throw createUserError ?? new Error("Failed to create test Admin");
  const { error: profileError } = await admin.from("profiles").insert({
    id: userData.user.id,
    username,
    role: "admin",
  });
  if (profileError) throw profileError;
  return userData.user.id;
}

async function signInAs(username: string, password: string) {
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

function minimalInput(overrides: Partial<CreateWorksiteInput> = {}): CreateWorksiteInput {
  return {
    name: overrides.name ?? "สำนักงานใหญ่",
    latitude: overrides.latitude ?? 13.7563,
    longitude: overrides.longitude ?? 100.5018,
    radiusMeters: overrides.radiusMeters ?? 100,
    enforceRadius: overrides.enforceRadius ?? true,
  };
}

async function ownerClient() {
  const username = uniqueUsername("owner");
  const password = "Owner-Password-1";
  await seedOwner(username, password);
  return signInAs(username, password);
}

describe("createWorksite", () => {
  it("lets an Owner create a Worksite and generates its Google Maps URL", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput({ name: "คลังสินค้า A" }));
    expect(worksite.name).toBe("คลังสินค้า A");
    expect(worksite.latitude).toBeCloseTo(13.7563);
    expect(worksite.longitude).toBeCloseTo(100.5018);
    expect(worksite.isActive).toBe(true);
    expect(worksite.googleMapsUrl).toBe(VALID_URL);
  });

  it("lets an Admin granted worksites:create create a Worksite", async () => {
    const owner = await ownerClient();
    const adminUsername = uniqueUsername("creator");
    const adminPassword = "Creator-Password-1";
    const adminId = await seedAdmin(adminUsername, adminPassword);
    await setPermissionGrant(owner, adminId, "worksites", "create", true);
    await setPermissionGrant(owner, adminId, "worksites", "read", true);

    const admin = await signInAs(adminUsername, adminPassword);
    const worksite = await createWorksite(admin, minimalInput());
    expect(worksite.name).toBe("สำนักงานใหญ่");
  });

  it("denies an Admin without worksites:create, both in service and via RLS", async () => {
    const adminUsername = uniqueUsername("nocreate");
    const adminPassword = "NoCreate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(createWorksite(admin, minimalInput())).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("worksites").insert({
      name: "Should",
      google_maps_url: VALID_URL,
      latitude: 13.7563,
      longitude: 100.5018,
      radius_meters: 100,
    }).select();
    expect(data ?? []).toHaveLength(0);
  });

  it.each([
    [NaN, 100],
    [95, 100],
    [13, 200],
  ])("rejects coordinates %s, %s", async (latitude, longitude) => {
    const owner = await ownerClient();
    await expect(createWorksite(owner, minimalInput({ latitude, longitude }))).rejects.toThrow(
      "กรุณาปักหมุดตำแหน่งไซต์งาน"
    );
  });

  it("rejects a radius below 10 meters", async () => {
    const owner = await ownerClient();
    await expect(createWorksite(owner, minimalInput({ radiusMeters: 5 }))).rejects.toThrow(
      "กรุณากรอกรัศมีระหว่าง 10-5000 เมตร"
    );
  });

  it("rejects a radius above 5000 meters", async () => {
    const owner = await ownerClient();
    await expect(createWorksite(owner, minimalInput({ radiusMeters: 5001 }))).rejects.toThrow(
      "กรุณากรอกรัศมีระหว่าง 10-5000 เมตร"
    );
  });

  it("rejects an empty name", async () => {
    const owner = await ownerClient();
    await expect(createWorksite(owner, minimalInput({ name: "  " }))).rejects.toThrow(
      "กรุณากรอกชื่อไซต์งาน"
    );
  });

  it("rejects a NaN radius", async () => {
    const owner = await ownerClient();
    await expect(createWorksite(owner, minimalInput({ radiusMeters: NaN }))).rejects.toThrow(
      "กรุณากรอกรัศมีระหว่าง 10-5000 เมตร"
    );
  });
});

describe("listWorksites / getWorksite", () => {
  it("lets an Owner list and read a single Worksite, excluding retired ones from the list", async () => {
    const owner = await ownerClient();
    const active = await createWorksite(owner, minimalInput({ name: "Active" }));
    const retired = await createWorksite(owner, minimalInput({ name: "Retired" }));
    await retireWorksite(owner, retired.id);

    const worksites = await listWorksites(owner);
    expect(worksites.some((w) => w.id === active.id)).toBe(true);
    expect(worksites.some((w) => w.id === retired.id)).toBe(false);

    const single = await getWorksite(owner, active.id);
    expect(single?.name).toBe("Active");
  });

  it("denies an Admin without worksites:read, both in service and via RLS", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput());

    const adminUsername = uniqueUsername("noread");
    const adminPassword = "NoRead-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(listWorksites(admin)).rejects.toThrow(PermissionDeniedError);
    await expect(getWorksite(admin, worksite.id)).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("worksites").select("id").eq("id", worksite.id);
    expect(data ?? []).toHaveLength(0);
  });
});

describe("updateWorksite", () => {
  it("lets an Owner update a Worksite's details, and position", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput({ name: "Before" }));
    const updated = await updateWorksite(owner, worksite.id, {
      name: "After",
      latitude: -33.8688,
      longitude: 151.2093,
      radiusMeters: 250,
      enforceRadius: false,
    });
    expect(updated.name).toBe("After");
    expect(updated.latitude).toBeCloseTo(-33.8688);
    expect(updated.longitude).toBeCloseTo(151.2093);
    expect(updated.radiusMeters).toBe(250);
    expect(updated.enforceRadius).toBe(false);
    expect(updated.googleMapsUrl).toBe("https://www.google.com/maps/search/?api=1&query=-33.8688,151.2093");
  });

  it("denies an Admin without worksites:update, both in service and via RLS", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput({ name: "Protected" }));

    const adminUsername = uniqueUsername("noupdate");
    const adminPassword = "NoUpdate-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(
      updateWorksite(admin, worksite.id, minimalInput({ name: "Attacker" }))
    ).rejects.toThrow(PermissionDeniedError);

    const { data } = await admin.from("worksites").update({ name: "Attacker" }).eq("id", worksite.id).select();
    expect(data ?? []).toHaveLength(0);
  });
});

describe("retireWorksite", () => {
  it("denies an Admin without worksites:delete", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput());

    const adminUsername = uniqueUsername("nodelete");
    const adminPassword = "NoDelete-Password-1";
    await seedAdmin(adminUsername, adminPassword);
    const admin = await signInAs(adminUsername, adminPassword);

    await expect(retireWorksite(admin, worksite.id)).rejects.toThrow(PermissionDeniedError);
  });

  it("lets an Owner retire a Worksite (soft delete, excluded from list)", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput());

    await retireWorksite(owner, worksite.id);
    const worksites = await listWorksites(owner);
    expect(worksites.some((w) => w.id === worksite.id)).toBe(false);
  });

  it("rejects retiring a non-existent worksite id", async () => {
    const owner = await ownerClient();
    await expect(
      retireWorksite(owner, "00000000-0000-0000-0000-000000000000")
    ).rejects.toThrow("ไม่พบไซต์งานนี้");
  });
});
