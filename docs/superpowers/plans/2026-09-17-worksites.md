# Worksites (ไซต์งาน) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a config-only "Worksite" (ไซต์งาน) admin resource — Owners/Admins create and manage named worksites with a location parsed from a Google Maps URL, a radius in meters, and a per-worksite toggle for whether the radius is enforced. No check-in/out UI or API is built; that belongs to the separate External App (see `CONTEXT.md`: Worksite, External App).

**Architecture:** Follows the Company Vehicles module exactly (same author, same repo, same day) as the reference precedent: a new standalone `worksites` permission-matrix resource, a `lib/worksites.ts` data-access module (`requireCan` app-layer gate + `worksites_*` RLS as the real second gate, writes through the service-role client), and an `app/admin/worksites/` CRUD UI (`page.tsx` / `actions.ts` / `create-worksite-form.tsx` / `worksite-row.tsx`). Google Maps URL parsing is split into its own pure, unit-tested module (`lib/google-maps-url.ts`), mirroring how `lib/vehicle-expiry.ts` was split out from `lib/vehicles.ts`.

**Tech Stack:** Next.js 16 (Server Actions), Supabase (Postgres + RLS), Vitest (unit + integration), TypeScript.

---

## Prerequisites

- `supabase start` must be running locally before any integration test task (Task 3+). If it isn't already running, run it now:
  ```bash
  npx supabase start
  ```
- Confirm `.env.test.local` exists with local Supabase credentials (see `README.md`). If it's missing, stop and ask — do not proceed with integration tests against a hosted project.

---

## File Structure

- Create: `supabase/migrations/20260917120000_add_worksites.sql` — new `worksites` table, RLS policies, extends `permission_grants_resource_check`
- Create: `lib/google-maps-url.ts` — pure `parseGoogleMapsUrl()` function, no I/O
- Create: `tests/unit/google-maps-url.test.ts` — unit tests for the parser
- Create: `lib/worksites.ts` — data-access module (CRUD), mirrors `lib/vehicles.ts`
- Create: `tests/integration/worksites.test.ts` — integration tests against local Supabase, mirrors `tests/integration/vehicles.test.ts`
- Modify: `lib/permissions.ts` — add `"worksites"` to `RESOURCES`
- Modify: `app/admin/permissions/page.tsx` — add `worksites` to `RESOURCE_LABELS`
- Modify: `app/admin/layout.tsx` — add `canViewWorksites` check + nav link
- Create: `app/admin/worksites/page.tsx`
- Create: `app/admin/worksites/actions.ts`
- Create: `app/admin/worksites/create-worksite-form.tsx`
- Create: `app/admin/worksites/worksite-row.tsx`

---

### Task 1: Google Maps URL parser (pure, unit-tested)

**Files:**
- Create: `lib/google-maps-url.ts`
- Test: `tests/unit/google-maps-url.test.ts`

Per the grill: only the `@lat,lng,zoom` link format (e.g. `https://www.google.com/maps/@13.7563,100.5018,15z` or with a place segment before it, `.../maps/place/Bangkok/@13.7563,100.5018,17z/data=...`) is accepted. Anything else (`?q=lat,lng`, place-ID links, garbage input) is rejected — the caller shows a validation error rather than guessing.

- [ ] **Step 1: Write the failing unit tests**

Create `tests/unit/google-maps-url.test.ts`:

```typescript
import { describe, expect, it } from "vitest";
import { parseGoogleMapsUrl } from "@/lib/google-maps-url";

/**
 * Worksite spec (grill, 2026-09-17; CONTEXT.md: Worksite): fast, pure unit
 * tests for the Google Maps URL parser — no database, no I/O. Only the
 * `@lat,lng,zoom` link format is supported; every other shape is rejected.
 */

describe("parseGoogleMapsUrl", () => {
  it("parses a bare @lat,lng,zoom URL", () => {
    const result = parseGoogleMapsUrl("https://www.google.com/maps/@13.7563,100.5018,15z");
    expect(result).toEqual({ latitude: 13.7563, longitude: 100.5018 });
  });

  it("parses an @lat,lng,zoom URL preceded by a place path segment", () => {
    const result = parseGoogleMapsUrl(
      "https://www.google.com/maps/place/Bangkok/@13.7563,100.5018,17z/data=!3m1!4b1"
    );
    expect(result).toEqual({ latitude: 13.7563, longitude: 100.5018 });
  });

  it("parses negative latitude/longitude", () => {
    const result = parseGoogleMapsUrl("https://www.google.com/maps/@-33.8688,151.2093,12z");
    expect(result).toEqual({ latitude: -33.8688, longitude: 151.2093 });
  });

  it("rejects a ?q=lat,lng URL (unsupported format)", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps?q=13.7563,100.5018")).toBeNull();
  });

  it("rejects a place-ID URL with no @lat,lng segment", () => {
    expect(
      parseGoogleMapsUrl("https://www.google.com/maps/place/Some+Place/data=!3m1!4b1")
    ).toBeNull();
  });

  it("rejects a latitude out of range", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/@95.0000,100.0000,15z")).toBeNull();
  });

  it("rejects a longitude out of range", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/@13.7563,200.0000,15z")).toBeNull();
  });

  it("rejects a non-URL string", () => {
    expect(parseGoogleMapsUrl("not a url")).toBeNull();
  });

  it("rejects an empty string", () => {
    expect(parseGoogleMapsUrl("")).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/unit/google-maps-url.test.ts`
Expected: FAIL — `Cannot find module '@/lib/google-maps-url'` (the module doesn't exist yet).

- [ ] **Step 3: Write the minimal implementation**

Create `lib/google-maps-url.ts`:

```typescript
/**
 * Worksite spec (grill, 2026-09-17; CONTEXT.md: Worksite): parses a
 * latitude/longitude pair out of a Google Maps URL an Admin pastes in.
 * Deliberately narrow — only the `@lat,lng,zoom` link format (what a
 * normal "copy link" from Google Maps produces when centered on a point)
 * is supported. `?q=lat,lng` links and place-ID links are rejected rather
 * than guessed at; see CONTEXT.md's decisions log for why.
 */

const AT_LAT_LNG_PATTERN = /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,|\/|$)/;

export interface ParsedCoordinates {
  latitude: number;
  longitude: number;
}

export function parseGoogleMapsUrl(url: string): ParsedCoordinates | null {
  const match = url.match(AT_LAT_LNG_PATTERN);
  if (!match) {
    return null;
  }

  const latitude = Number(match[1]);
  const longitude = Number(match[2]);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  if (latitude < -90 || latitude > 90) {
    return null;
  }
  if (longitude < -180 || longitude > 180) {
    return null;
  }

  return { latitude, longitude };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/unit/google-maps-url.test.ts`
Expected: PASS, all 9 tests green.

- [ ] **Step 5: Commit**

```bash
git add lib/google-maps-url.ts tests/unit/google-maps-url.test.ts
git commit -m "feat: add Google Maps URL coordinate parser for Worksites"
```

---

### Task 2: `worksites` database table and RLS policies

**Files:**
- Create: `supabase/migrations/20260917120000_add_worksites.sql`

Mirrors `supabase/migrations/20260917113000_add_vehicles.sql`: a new standalone permission-matrix resource, its own table, standard RLS (select/insert/update/delete gated by the matching `permission_grants` row, plus the active-account guard). No assignment/foreign-key relationship to `people` — the grill settled Worksites as a standalone list.

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/20260917120000_add_worksites.sql`:

```sql
-- Worksites (CONTEXT.md: Worksite; grill 2026-09-17): a new standalone
-- permission-matrix resource, independent from Employees/Departments/
-- Vehicles. Config-only — this system stores name, parsed lat/lng, radius,
-- and the enforce_radius toggle for a future External App to consume;
-- check-in/out itself is out of scope here (see CONTEXT.md decisions log).

alter table public.permission_grants
  drop constraint if exists permission_grants_resource_check;
alter table public.permission_grants
  add constraint permission_grants_resource_check
  check (resource in ('employees', 'website_content', 'company_settings', 'departments', 'vehicles', 'worksites'));

create table public.worksites (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  google_maps_url text not null check (btrim(google_maps_url) <> ''),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_meters integer not null check (radius_meters between 10 and 5000),
  enforce_radius boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.worksites enable row level security;

create policy worksites_select on public.worksites for select to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'read' and granted
));
create policy worksites_insert on public.worksites for insert to authenticated
with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'create' and granted
));
create policy worksites_update on public.worksites for update to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'update' and granted
)) with check (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'update' and granted
));
create policy worksites_delete on public.worksites for delete to authenticated
using (public.is_owner() or exists (
  select 1 from public.permission_grants
  where admin_id = auth.uid() and resource = 'worksites' and action = 'delete' and granted
));

create policy worksites_active_account_guard on public.worksites as restrictive
for all to authenticated using (public.is_active_and_password_ready())
with check (public.is_active_and_password_ready());
```

- [ ] **Step 2: Apply the migration to the local Supabase instance**

Run: `npx supabase db reset`
Expected: Output ends with `Finished supabase db reset` (or equivalent success), no SQL errors. This reapplies every migration, including the new one, against the local stack.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260917120000_add_worksites.sql
git commit -m "feat: add worksites table, RLS, and permission-matrix resource"
```

---

### Task 3: `lib/worksites.ts` data-access module

**Files:**
- Create: `lib/worksites.ts`
- Test: `tests/integration/worksites.test.ts`

Mirrors `lib/vehicles.ts` / `tests/integration/vehicles.test.ts`. No assignment logic (Worksites have no relationship to Employees), so this is simpler than Vehicles: `create`, `update`, `list` (active only), `get`, `retire` (soft delete, `is_active = false`, no "still assigned" guard since there's nothing to guard against).

- [ ] **Step 1: Write the failing integration tests**

Create `tests/integration/worksites.test.ts`:

```typescript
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

const VALID_URL = "https://www.google.com/maps/@13.7563,100.5018,15z";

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
    googleMapsUrl: overrides.googleMapsUrl ?? VALID_URL,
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
  it("lets an Owner create a Worksite, parsing lat/lng from the URL", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput({ name: "คลังสินค้า A" }));
    expect(worksite.name).toBe("คลังสินค้า A");
    expect(worksite.latitude).toBeCloseTo(13.7563);
    expect(worksite.longitude).toBeCloseTo(100.5018);
    expect(worksite.isActive).toBe(true);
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

  it("rejects a Google Maps URL that isn't the @lat,lng,zoom format", async () => {
    const owner = await ownerClient();
    await expect(
      createWorksite(owner, minimalInput({ googleMapsUrl: "https://www.google.com/maps?q=13.7563,100.5018" }))
    ).rejects.toThrow("กรุณาวาง URL");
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
  it("lets an Owner update a Worksite's details, including re-parsing a new URL", async () => {
    const owner = await ownerClient();
    const worksite = await createWorksite(owner, minimalInput({ name: "Before" }));
    const updated = await updateWorksite(owner, worksite.id, {
      name: "After",
      googleMapsUrl: "https://www.google.com/maps/@-33.8688,151.2093,12z",
      radiusMeters: 250,
      enforceRadius: false,
    });
    expect(updated.name).toBe("After");
    expect(updated.latitude).toBeCloseTo(-33.8688);
    expect(updated.longitude).toBeCloseTo(151.2093);
    expect(updated.radiusMeters).toBe(250);
    expect(updated.enforceRadius).toBe(false);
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
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/integration/worksites.test.ts`
Expected: FAIL — `Cannot find module '@/lib/worksites'` (the module doesn't exist yet).

- [ ] **Step 3: Write the minimal implementation**

Create `lib/worksites.ts`:

```typescript
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { parseGoogleMapsUrl } from "./google-maps-url";

export { PermissionDeniedError } from "./permissions";

/**
 * Worksites (CONTEXT.md: Worksite; grill 2026-09-17). Config-only — this
 * system stores name, parsed lat/lng, radius, and the enforce_radius
 * toggle; it does not build check-in/out itself (External App's job, see
 * CONTEXT.md decisions log). Gated by the standalone `worksites`
 * permission-matrix resource, same two-layer pattern as
 * `lib/vehicles.ts`: `requireCan` here, `worksites_*` RLS as the second
 * gate on the caller's own client. Writes route through the service-role
 * client for the same SELECT-visibility-on-RETURNING reason documented in
 * `lib/employees.ts`'s module docstring.
 */
function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "worksites", action);
}

export const MIN_RADIUS_METERS = 10;
export const MAX_RADIUS_METERS = 5000;

export interface Worksite {
  id: string;
  name: string;
  googleMapsUrl: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  enforceRadius: boolean;
  isActive: boolean;
}

const WORKSITE_COLUMNS =
  "id, name, google_maps_url, latitude, longitude, radius_meters, enforce_radius, is_active";

interface WorksiteRow {
  id: string;
  name: string;
  google_maps_url: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  enforce_radius: boolean;
  is_active: boolean;
}

function toWorksite(row: WorksiteRow): Worksite {
  return {
    id: row.id,
    name: row.name,
    googleMapsUrl: row.google_maps_url,
    latitude: row.latitude,
    longitude: row.longitude,
    radiusMeters: row.radius_meters,
    enforceRadius: row.enforce_radius,
    isActive: row.is_active,
  };
}

export interface CreateWorksiteInput {
  name: string;
  googleMapsUrl: string;
  radiusMeters: number;
  enforceRadius: boolean;
}

export type UpdateWorksiteInput = CreateWorksiteInput;

function requireWorksiteFields(input: CreateWorksiteInput) {
  const name = input.name.trim();
  if (!name) throw new Error("กรุณากรอกชื่อไซต์งาน");

  const coordinates = parseGoogleMapsUrl(input.googleMapsUrl);
  if (!coordinates) {
    throw new Error(
      "กรุณาวาง URL แผนที่ Google Maps ที่มีพิกัดในรูปแบบ @ละติจูด,ลองจิจูด (เช่น .../maps/@13.7563,100.5018,15z)"
    );
  }

  if (input.radiusMeters < MIN_RADIUS_METERS || input.radiusMeters > MAX_RADIUS_METERS) {
    throw new Error(`กรุณากรอกรัศมีระหว่าง ${MIN_RADIUS_METERS}-${MAX_RADIUS_METERS} เมตร`);
  }

  return { name, coordinates };
}

/** Lists every active Worksite. Requires `worksites:read`. */
export async function listWorksites(supabase: SupabaseClient): Promise<Worksite[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("worksites")
    .select(WORKSITE_COLUMNS)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as WorksiteRow[]).map(toWorksite);
}

/** Reads a single Worksite by id. Requires `worksites:read`. */
export async function getWorksite(
  supabase: SupabaseClient,
  id: string
): Promise<Worksite | null> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("worksites")
    .select(WORKSITE_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ? toWorksite(data as WorksiteRow) : null;
}

/** Creates a new Worksite. Requires `worksites:create`. */
export async function createWorksite(
  supabase: SupabaseClient,
  input: CreateWorksiteInput
): Promise<Worksite> {
  await requireCan(supabase, "create");

  const { name, coordinates } = requireWorksiteFields(input);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("worksites")
    .insert({
      name,
      google_maps_url: input.googleMapsUrl.trim(),
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      radius_meters: input.radiusMeters,
      enforce_radius: input.enforceRadius,
    })
    .select(WORKSITE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่สามารถเพิ่มไซต์งานได้");
  }

  return toWorksite(data as WorksiteRow);
}

/** Updates a Worksite's details. Requires `worksites:update`. */
export async function updateWorksite(
  supabase: SupabaseClient,
  id: string,
  input: UpdateWorksiteInput
): Promise<Worksite> {
  await requireCan(supabase, "update");

  const { name, coordinates } = requireWorksiteFields(input);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("worksites")
    .update({
      name,
      google_maps_url: input.googleMapsUrl.trim(),
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      radius_meters: input.radiusMeters,
      enforce_radius: input.enforceRadius,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(WORKSITE_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "ไม่พบไซต์งานนี้");
  }

  return toWorksite(data as WorksiteRow);
}

/** Retires a Worksite (`is_active = false`, never a hard delete). Requires `worksites:delete`. */
export async function retireWorksite(supabase: SupabaseClient, id: string): Promise<void> {
  await requireCan(supabase, "delete");

  const serviceRole = createServiceRoleSupabaseClient();
  const { error } = await serviceRole
    .from("worksites")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    throw new Error(error.message);
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/integration/worksites.test.ts`
Expected: PASS, all tests green. (Requires `supabase start` to be running.)

- [ ] **Step 5: Commit**

```bash
git add lib/worksites.ts tests/integration/worksites.test.ts
git commit -m "feat: add lib/worksites.ts data-access module"
```

---

### Task 4: Wire `worksites` into the permission matrix and nav

**Files:**
- Modify: `lib/permissions.ts`
- Modify: `app/admin/permissions/page.tsx`
- Modify: `app/admin/layout.tsx`

No new tests in this task — `RESOURCES` and `RESOURCE_LABELS` are plain data, and the existing `tests/unit/permissions.test.ts` / `tests/integration/permissions.test.ts` don't hardcode the resource list (verified: no `RESOURCES`/`vehicles` references in either file), so adding a new resource string doesn't need new assertions there. The nav link is exercised manually in Task 6.

- [ ] **Step 1: Add `worksites` to the resource list**

In `lib/permissions.ts`, change:

```typescript
export const RESOURCES = [
  "employees",
  "website_content",
  "company_settings",
  "departments",
  "vehicles",
] as const;
```

to:

```typescript
export const RESOURCES = [
  "employees",
  "website_content",
  "company_settings",
  "departments",
  "vehicles",
  "worksites",
] as const;
```

- [ ] **Step 2: Add the label in the permission matrix UI**

In `app/admin/permissions/page.tsx`, change:

```typescript
const RESOURCE_LABELS: Record<(typeof RESOURCES)[number], string> = {
  employees: "พนักงาน",
  website_content: "เนื้อหาเว็บไซต์ (เลิกใช้แล้ว)",
  company_settings: "ตั้งค่าเว็บไซต์",
  departments: "แผนก",
  vehicles: "รถบริษัท",
};
```

to:

```typescript
const RESOURCE_LABELS: Record<(typeof RESOURCES)[number], string> = {
  employees: "พนักงาน",
  website_content: "เนื้อหาเว็บไซต์ (เลิกใช้แล้ว)",
  company_settings: "ตั้งค่าเว็บไซต์",
  departments: "แผนก",
  vehicles: "รถบริษัท",
  worksites: "ไซต์งาน",
};
```

- [ ] **Step 3: Add the nav link**

In `app/admin/layout.tsx`, change:

```typescript
  const canViewVehicles = canPerform(profile, "vehicles", "read", grants);
```

to:

```typescript
  const canViewVehicles = canPerform(profile, "vehicles", "read", grants);
  const canViewWorksites = canPerform(profile, "worksites", "read", grants);
```

and change:

```typescript
  if (canViewVehicles) {
    navLinks.push({ href: "/admin/vehicles", label: "รถบริษัท", description: "ทรัพย์สินและการผูกกับพนักงาน" });
  }
```

to:

```typescript
  if (canViewVehicles) {
    navLinks.push({ href: "/admin/vehicles", label: "รถบริษัท", description: "ทรัพย์สินและการผูกกับพนักงาน" });
  }
  if (canViewWorksites) {
    navLinks.push({ href: "/admin/worksites", label: "ไซต์งาน", description: "ตำแหน่งและรัศมีสำหรับ Check-in" });
  }
```

- [ ] **Step 4: Run the full test suite to confirm nothing broke**

Run: `npm test`
Expected: PASS, all existing + new tests green.

- [ ] **Step 5: Commit**

```bash
git add lib/permissions.ts app/admin/permissions/page.tsx app/admin/layout.tsx
git commit -m "feat: wire worksites into the permission matrix and admin nav"
```

---

### Task 5: `/admin/worksites` CRUD UI

**Files:**
- Create: `app/admin/worksites/page.tsx`
- Create: `app/admin/worksites/actions.ts`
- Create: `app/admin/worksites/create-worksite-form.tsx`
- Create: `app/admin/worksites/worksite-row.tsx`

Mirrors `app/admin/vehicles/`. No automated tests for this task (Server Components + Server Actions wiring — the existing repo convention is to verify Vehicles-style admin UI manually, per `app/admin/vehicles/*` having no dedicated component tests); Task 6 verifies it in a real browser instead. The `enforceRadius` boolean is submitted via a `NativeSelect` (yes/no), matching the existing `vehicleType` field pattern — not the `Switch` component, which has no established precedent for participating in a `FormData`-driven Server Action form in this codebase.

- [ ] **Step 1: Write the Server Actions**

Create `app/admin/worksites/actions.ts`:

```typescript
"use server";

import { revalidatePath } from "next/cache";
import {
  createWorksite,
  retireWorksite,
  updateWorksite,
  type CreateWorksiteInput,
} from "@/lib/worksites";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Server Actions behind the /admin/worksites UI — thin wrappers around
 * lib/worksites.ts, no business logic, same precedent as
 * app/admin/vehicles/actions.ts.
 */

export interface WorksitesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function readWorksiteInput(formData: FormData): CreateWorksiteInput {
  const radiusRaw = formData.get("radiusMeters")?.toString() ?? "";
  const radiusMeters = Number.parseInt(radiusRaw, 10);

  return {
    name: formData.get("name")?.toString().trim() ?? "",
    googleMapsUrl: formData.get("googleMapsUrl")?.toString().trim() ?? "",
    radiusMeters: Number.isFinite(radiusMeters) ? radiusMeters : 0,
    enforceRadius: formData.get("enforceRadius")?.toString() === "yes",
  };
}

export async function createWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const supabase = await createServerActionSupabaseClient();

  try {
    const worksite = await createWorksite(supabase, readWorksiteInput(formData));
    revalidatePath("/admin/worksites");
    return { notice: `เพิ่มไซต์งาน "${worksite.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเพิ่มไซต์งานได้") };
  }
}

export async function updateWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const worksiteId = formData.get("worksiteId")?.toString() ?? "";
  if (!worksiteId) {
    return { error: "ไม่พบรหัสไซต์งาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateWorksite(supabase, worksiteId, readWorksiteInput(formData));
    revalidatePath("/admin/worksites");
    return { notice: "แก้ไขข้อมูลไซต์งานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขข้อมูลไซต์งานได้") };
  }
}

export async function retireWorksiteAction(
  _prevState: WorksitesActionState,
  formData: FormData
): Promise<WorksitesActionState> {
  const worksiteId = formData.get("worksiteId")?.toString() ?? "";
  if (!worksiteId) {
    return { error: "ไม่พบรหัสไซต์งาน" };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await retireWorksite(supabase, worksiteId);
    revalidatePath("/admin/worksites");
    return { notice: "ปิดใช้งานไซต์งานเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถปิดใช้งานไซต์งานได้") };
  }
}
```

- [ ] **Step 2: Write the create form**

Create `app/admin/worksites/create-worksite-form.tsx`:

```typescript
"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createWorksiteAction, type WorksitesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { MIN_RADIUS_METERS, MAX_RADIUS_METERS } from "@/lib/worksites";
import { toast } from "sonner";

const initialState: WorksitesActionState = {};

export function CreateWorksiteForm() {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createWorksiteAction, initialState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus /> เพิ่มไซต์งาน
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>เพิ่มไซต์งาน</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="name">ชื่อไซต์งาน</Label>
            <Input id="name" name="name" required />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="googleMapsUrl">URL แผนที่ Google Maps</Label>
            <Input
              id="googleMapsUrl"
              name="googleMapsUrl"
              placeholder="https://www.google.com/maps/@13.7563,100.5018,15z"
              required
            />
            <p className="text-xs text-muted-foreground">
              วาง URL ที่มีพิกัดในรูปแบบ @ละติจูด,ลองจิจูด เท่านั้น
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="radiusMeters">รัศมี (เมตร)</Label>
              <Input
                id="radiusMeters"
                name="radiusMeters"
                type="number"
                min={MIN_RADIUS_METERS}
                max={MAX_RADIUS_METERS}
                defaultValue={100}
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="enforceRadius">บังคับให้อยู่ในรัศมี</Label>
              <NativeSelect id="enforceRadius" name="enforceRadius" defaultValue="yes">
                <NativeSelectOption value="yes">บังคับ</NativeSelectOption>
                <NativeSelectOption value="no">ไม่บังคับ</NativeSelectOption>
              </NativeSelect>
            </div>
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มไซต์งาน"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 3: Write the row component**

Create `app/admin/worksites/worksite-row.tsx`:

```typescript
"use client";

import { useActionState, useEffect, useState } from "react";
import type { Worksite } from "@/lib/worksites";
import { MIN_RADIUS_METERS, MAX_RADIUS_METERS } from "@/lib/worksites";
import {
  retireWorksiteAction,
  updateWorksiteAction,
  type WorksitesActionState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { toast } from "sonner";

const initialState: WorksitesActionState = {};

export function WorksiteRow({
  worksite,
  canUpdate,
  canDelete,
}: {
  worksite: Worksite;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [updateState, updateAction, updatePending] = useActionState(updateWorksiteAction, initialState);
  const [retireState, retireAction, retirePending] = useActionState(retireWorksiteAction, initialState);

  useEffect(() => {
    if (updateState.notice) {
      toast.success(updateState.notice);
      queueMicrotask(() => setEditing(false));
    } else if (updateState.error) {
      toast.error(updateState.error);
    }
  }, [updateState.notice, updateState.error]);

  useEffect(() => {
    if (retireState.notice) toast.success(retireState.notice);
    else if (retireState.error) toast.error(retireState.error);
  }, [retireState.notice, retireState.error]);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-800 dark:text-slate-100">{worksite.name}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {worksite.latitude.toFixed(6)}, {worksite.longitude.toFixed(6)}
          </p>
          <p className="text-xs text-muted-foreground">
            รัศมี {worksite.radiusMeters} ม. — {worksite.enforceRadius ? "บังคับ" : "ไม่บังคับ"}
          </p>
        </div>
        <div className="flex gap-2">
          {canUpdate && (
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <DialogTitle>แก้ไขไซต์งาน</DialogTitle>
                </DialogHeader>
                <form action={updateAction} className="flex flex-col gap-3">
                  <Input type="hidden" name="worksiteId" value={worksite.id} />
                  <div className="flex flex-col gap-1">
                    <Label>ชื่อไซต์งาน</Label>
                    <Input name="name" defaultValue={worksite.name} required />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>URL แผนที่ Google Maps</Label>
                    <Input name="googleMapsUrl" defaultValue={worksite.googleMapsUrl} required />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>รัศมี (เมตร)</Label>
                      <Input
                        name="radiusMeters"
                        type="number"
                        min={MIN_RADIUS_METERS}
                        max={MAX_RADIUS_METERS}
                        defaultValue={worksite.radiusMeters}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>บังคับให้อยู่ในรัศมี</Label>
                      <NativeSelect name="enforceRadius" defaultValue={worksite.enforceRadius ? "yes" : "no"}>
                        <NativeSelectOption value="yes">บังคับ</NativeSelectOption>
                        <NativeSelectOption value="no">ไม่บังคับ</NativeSelectOption>
                      </NativeSelect>
                    </div>
                  </div>
                  {updateState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {updateState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={updatePending} className="self-start">
                    {updatePending ? "กำลังบันทึก..." : "บันทึก"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}
          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>
                ปิดใช้งาน
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>ปิดใช้งาน {worksite.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    ไซต์งานจะไม่แสดงในรายการอีก การดำเนินการนี้ไม่สามารถย้อนกลับได้
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                  <form action={retireAction}>
                    <Input type="hidden" name="worksiteId" value={worksite.id} />
                    <Button type="submit" disabled={retirePending} variant="destructive" className="w-full">
                      {retirePending ? "กำลังปิดใช้งาน..." : "ยืนยันปิดใช้งาน"}
                    </Button>
                  </form>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>
    </li>
  );
}
```

- [ ] **Step 4: Write the page**

Create `app/admin/worksites/page.tsx`:

```typescript
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listWorksites, PermissionDeniedError } from "@/lib/worksites";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateWorksiteForm } from "./create-worksite-form";
import { WorksiteRow } from "./worksite-row";

export const metadata = {
  title: "ไซต์งาน",
};

export default async function WorksitesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "worksites", "create", grants);
  const canUpdate = canPerform(profile, "worksites", "update", grants);
  const canDelete = canPerform(profile, "worksites", "delete", grants);

  let worksites;
  try {
    worksites = await listWorksites(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ไซต์งาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลไซต์งาน กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>worksites:read</code> ในหน้าสิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">ไซต์งาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ไซต์งาน</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ตำแหน่งและรัศมีสำหรับ Check-in/Check-out (ใช้งานจริงผ่าน External App)
          </p>
        </div>
        {canCreate && <CreateWorksiteForm />}
      </div>

      {worksites.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">ยังไม่มีไซต์งาน</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {worksites.map((worksite) => (
            <WorksiteRow
              key={worksite.id}
              worksite={worksite}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Run the full test suite**

Run: `npm test`
Expected: PASS, all tests green (this task added no new automated tests, so the count should match the end of Task 4).

- [ ] **Step 6: Run the linter**

Run: `npm run lint`
Expected: No errors.

- [ ] **Step 7: Commit**

```bash
git add app/admin/worksites/
git commit -m "feat: add /admin/worksites CRUD UI"
```

---

### Task 6: Manual verification in the browser

**Files:** none (verification only)

- [ ] **Step 1: Start the dev server**

Run: `npm run dev`

- [ ] **Step 2: Sign in as an Owner and open `/admin/worksites`**

Confirm the "ไซต์งาน" nav link appears and the page loads with an empty state ("ยังไม่มีไซต์งาน").

- [ ] **Step 3: Create a Worksite with a valid URL**

Use `https://www.google.com/maps/@13.7563,100.5018,15z`, name "สำนักงานใหญ่", radius 150, บังคับ = บังคับ. Confirm it appears in the list with the parsed coordinates shown.

- [ ] **Step 4: Create a Worksite with an invalid URL**

Use `https://www.google.com/maps?q=13.7563,100.5018`. Confirm the form shows the Thai validation error and does not create a row.

- [ ] **Step 5: Edit and retire a Worksite**

Edit the radius and the บังคับ toggle, save, confirm the row updates. Then retire it and confirm it disappears from the list.

- [ ] **Step 6: Confirm permission gating**

In `/admin/permissions`, confirm "ไซต์งาน" appears as a resource row with create/read/update/delete columns, and that toggling grants for a test Admin account correctly shows/hides the `/admin/worksites` nav link and CRUD buttons for that Admin.

- [ ] **Step 7: Leave the session logged in**

Per project convention, do not log out after this manual pass — leave the browser session as-is.

---

## Self-Review Notes

- **Spec coverage:** name ✅ (Task 3/5), Google Maps URL + parsing restricted to `@lat,lng,zoom` ✅ (Task 1), radius 10–5000m ✅ (Task 2/3), per-worksite `enforce_radius` toggle ✅ (Task 2/3/5), `is_active` soft delete ✅ (Task 2/3), no employee relationship ✅ (schema has no FK to `people`), config-only / no check-in UI or API ✅ (nothing in this plan builds either), permission-matrix resource ✅ (Task 2/4), CONTEXT.md/ADR ✅ (already done in the prior domain-modeling pass, not part of this plan).
- **Placeholder scan:** none found — every step has complete code or an exact command.
- **Type consistency:** `CreateWorksiteInput` (Task 3) is reused unchanged as `UpdateWorksiteInput`; the same shape is what `readWorksiteInput` (Task 5) builds and what the forms submit. `Worksite`/`WorksiteRow`/`toWorksite` field names are consistent across Task 3 and Task 5's UI components (`radiusMeters`, `enforceRadius`, `googleMapsUrl`, `latitude`, `longitude`).
