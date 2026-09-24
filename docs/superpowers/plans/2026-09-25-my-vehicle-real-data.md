# My Vehicle Real Data + Admin Vehicle Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Android "รถของฉัน" screen shows only real data, and vehicle brand / model / type become admin-managed catalogs in emp-hr.

**Architecture:** emp-hr gets three catalog tables (`vehicle_types`, `vehicle_brands`, `vehicle_models`) that `vehicles` references by id; the legacy text columns `brand`/`model` are kept in sync by DB triggers so all existing readers keep working. A new aggregate endpoint `GET /api/employee-app/vehicle/mine` feeds the app; the Android screen is rewritten around a `Load<MyVehicle?>` ViewModel.

**Tech Stack:** emp-hr = Next.js 16 (App Router, server actions), Supabase (Postgres + RLS), vitest (unit + integration against LOCAL Supabase only). Android = Kotlin, Jetpack Compose, kotlinx-serialization, OkHttp, JUnit + MockWebServer.

**Spec:** `docs/superpowers/specs/2026-09-25-my-vehicle-real-data-design.md` (this plan supersedes it where they differ — see "Deviations from the spec" at the bottom).

**Repos and paths**
- `EMP` = `/Users/mckazine/Desktop/emp-hr` (git repo, branch `feature/hr-back-office`; it has many unrelated uncommitted changes — **always `git add` explicit paths, never `git add -A`**).
- `APP` = `/Users/mckazine/Desktop/Claude_Design/vconnect` (Android, not a git repo — no commits there).
- Next.js in `EMP` is a version with breaking changes (see `EMP/AGENTS.md`). This plan only copies patterns already used in the repo (server actions, `useActionState`, route handlers), so no new Next APIs are introduced.

**Prerequisite for every integration test:** local Supabase must be running and migrated:
```bash
cd /Users/mckazine/Desktop/emp-hr
npm run supabase:start          # once; prints local URL/keys, must match .env.test.local
npx supabase migration up       # applies pending migrations to the LOCAL db only
```
`tests/setup-env.ts` refuses to run against a non-local URL, so tests can never touch the hosted DB.

---

## File map

**emp-hr (create)**
- `supabase/migrations/20260928090000_vehicle_catalog.sql` — tables, FKs, backfill, sync triggers, RLS.
- `lib/vehicle-catalog.ts` — catalog CRUD service + `normalizeCatalogName`.
- `lib/my-vehicle.ts` — `summarizeYearRepairs` (pure) + `getMyVehicle(personId)`.
- `app/api/employee-app/vehicle/mine/route.ts` — the endpoint.
- `app/admin/vehicles/catalog/{page.tsx,actions.ts,catalog-section.tsx}` — admin CRUD UI.
- `app/admin/vehicles/vehicle-catalog-fields.tsx` — shared brand/model/type dropdowns for the vehicle forms.
- `tests/unit/vehicle-catalog.test.ts`, `tests/unit/my-vehicle.test.ts`
- `tests/integration/vehicle-catalog.test.ts`, `tests/integration/vehicle-catalog-helpers.ts`, `tests/integration/my-vehicle-route.test.ts`

**emp-hr (modify)**
- `lib/vehicles.ts` — ids instead of brand/model/type strings.
- `lib/fuel/app-issues.ts` — export `latestOdometer`.
- `app/admin/vehicles/{actions.ts,create-vehicle-form.tsx,vehicle-row.tsx,page.tsx}`
- `tests/integration/vehicles.test.ts`

**APP (modify/create)** under `app/src/main/java/com/vsctech/v_connect/`
- `data/remote/ApiModels.kt`, `data/remote/EmpHrApi.kt`
- `domain/Rules.kt` (add `VehicleDocRules`)
- `feature/VehicleScreen.kt` (rewrite)
- tests: `app/src/test/java/com/vsctech/v_connect/data/EmpHrApiTest.kt`, `.../domain/RulesTest.kt`

---

## Part A — emp-hr backend

### Task 1: Migration (catalog tables, backfill, triggers, RLS)

**Files:**
- Create: `EMP/supabase/migrations/20260928090000_vehicle_catalog.sql`

- [ ] **Step 1: Write the migration**

```sql
-- Vehicle catalogs (types / brands / models) managed by admins. `vehicles`
-- references them by id. The legacy text columns `brand` and `model` stay
-- (many readers use them for labels) and are kept in sync by triggers, so
-- renaming a catalog entry updates every vehicle's label. `vehicle_type`
-- (the old 4-value enum) becomes a nullable legacy column that is no longer
-- written by the app; `type_id` replaces it.

create table public.vehicle_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vehicle_types_name_key on public.vehicle_types (lower(btrim(name)));

create table public.vehicle_brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vehicle_brands_name_key on public.vehicle_brands (lower(btrim(name)));

create table public.vehicle_models (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.vehicle_brands(id) on delete restrict,
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vehicle_models_brand_id_id_key unique (brand_id, id)
);
create unique index vehicle_models_brand_name_key on public.vehicle_models (brand_id, lower(btrim(name)));

alter table public.vehicles
  add column type_id uuid references public.vehicle_types(id) on delete restrict,
  add column brand_id uuid references public.vehicle_brands(id) on delete restrict,
  add column model_id uuid;

alter table public.vehicles alter column vehicle_type drop not null;
alter table public.vehicles drop constraint if exists vehicles_vehicle_type_check;

-- Backfill from the data already in `vehicles`.
insert into public.vehicle_types (name) values ('รถเก๋ง'), ('กระบะ'), ('ตู้'), ('มอเตอร์ไซค์');

insert into public.vehicle_brands (name)
select distinct on (lower(btrim(brand))) btrim(brand)
from public.vehicles
order by lower(btrim(brand)), created_at;

insert into public.vehicle_models (brand_id, name)
select distinct on (b.id, lower(btrim(v.model))) b.id, btrim(v.model)
from public.vehicles v
join public.vehicle_brands b on lower(btrim(b.name)) = lower(btrim(v.brand))
order by b.id, lower(btrim(v.model)), v.created_at;

update public.vehicles v
set type_id = t.id
from public.vehicle_types t
where t.name = case v.vehicle_type
  when 'sedan' then 'รถเก๋ง'
  when 'pickup' then 'กระบะ'
  when 'van' then 'ตู้'
  when 'motorcycle' then 'มอเตอร์ไซค์'
end;

update public.vehicles v
set brand_id = b.id
from public.vehicle_brands b
where lower(btrim(b.name)) = lower(btrim(v.brand));

update public.vehicles v
set model_id = m.id
from public.vehicle_models m
where m.brand_id = v.brand_id and lower(btrim(m.name)) = lower(btrim(v.model));

-- A vehicle's model must belong to its brand (MATCH SIMPLE: skipped while model_id is null).
alter table public.vehicles
  add constraint vehicles_brand_model_fk
  foreign key (brand_id, model_id) references public.vehicle_models (brand_id, id);

create index vehicles_type_id_idx on public.vehicles (type_id);
create index vehicles_brand_id_idx on public.vehicles (brand_id);

-- Keep the legacy text columns in sync with the catalogs.
create or replace function public.sync_vehicle_names()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.brand_id is not null then
    select name into new.brand from public.vehicle_brands where id = new.brand_id;
  end if;
  if new.model_id is not null then
    select name into new.model from public.vehicle_models where id = new.model_id;
  end if;
  return new;
end;
$$;

create trigger vehicles_sync_names
before insert or update of brand_id, model_id on public.vehicles
for each row execute function public.sync_vehicle_names();

create or replace function public.propagate_brand_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.vehicles set brand = new.name, updated_at = now() where brand_id = new.id;
  end if;
  return new;
end;
$$;

create trigger vehicle_brands_propagate_name
after update of name on public.vehicle_brands
for each row execute function public.propagate_brand_name();

create or replace function public.propagate_model_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.vehicles set model = new.name, updated_at = now() where model_id = new.id;
  end if;
  return new;
end;
$$;

create trigger vehicle_models_propagate_name
after update of name on public.vehicle_models
for each row execute function public.propagate_model_name();

-- RLS: same `vehicles` permission resource as the vehicles table. No delete
-- policy: catalog entries are deactivated, never deleted.
do $$
declare t text;
begin
  foreach t in array array['vehicle_types', 'vehicle_brands', 'vehicle_models'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      $p$create policy %I on public.%I for select to authenticated using (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'read' and granted))$p$,
      t || '_select', t);
    execute format(
      $p$create policy %I on public.%I for insert to authenticated with check (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'create' and granted))$p$,
      t || '_insert', t);
    execute format(
      $p$create policy %I on public.%I for update to authenticated using (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted))
        with check (public.is_owner() or exists (
        select 1 from public.permission_grants
        where admin_id = auth.uid() and resource = 'vehicles' and action = 'update' and granted))$p$,
      t || '_update', t);
    execute format(
      $p$create policy %I on public.%I as restrictive for all to authenticated
        using (public.is_active_and_password_ready()) with check (public.is_active_and_password_ready())$p$,
      t || '_active_account_guard', t);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
```

- [ ] **Step 2: Apply to the LOCAL database**

Run:
```bash
cd /Users/mckazine/Desktop/emp-hr && npx supabase migration up
```
Expected: output lists `20260928090000_vehicle_catalog.sql` applied, no errors. (If the local stack isn't running: `npm run supabase:start` first.)

- [ ] **Step 3: Sanity-check the trigger and constraint through the API, then commit**

Run:
```bash
cd /Users/mckazine/Desktop/emp-hr && npx vitest run tests/integration/vehicles.test.ts tests/integration/repairs.test.ts
```
Expected: still PASS (legacy inserts with `brand`, `model`, `vehicle_type: "pickup"` remain valid because the check was dropped and the new columns are nullable).

```bash
git add supabase/migrations/20260928090000_vehicle_catalog.sql
git commit -m "feat(vehicles): catalog tables for type, brand and model

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```

---

### Task 2: Catalog service (`lib/vehicle-catalog.ts`)

**Files:**
- Create: `EMP/lib/vehicle-catalog.ts`
- Create: `EMP/tests/unit/vehicle-catalog.test.ts`
- Create: `EMP/tests/integration/vehicle-catalog-helpers.ts`
- Create: `EMP/tests/integration/vehicle-catalog.test.ts`
- Modify: `EMP/tests/integration/fuel-helpers.ts` (widen `adminSession` grant type)

- [ ] **Step 1: Write the failing unit test**

`tests/unit/vehicle-catalog.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { isCatalogKind, normalizeCatalogName } from "@/lib/vehicle-catalog";

describe("normalizeCatalogName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeCatalogName("  D  Max ", "model")).toBe("D Max");
  });

  it("rejects a blank name with the kind in the message", () => {
    expect(() => normalizeCatalogName("   ", "brand")).toThrow("กรุณากรอกชื่อยี่ห้อรถ");
    expect(() => normalizeCatalogName("", "type")).toThrow("กรุณากรอกชื่อประเภทรถ");
  });

  it("rejects names over 100 characters", () => {
    expect(() => normalizeCatalogName("ก".repeat(101), "model")).toThrow("ยาวเกินไป");
  });
});

describe("isCatalogKind", () => {
  it("accepts only the three kinds", () => {
    expect(isCatalogKind("type")).toBe(true);
    expect(isCatalogKind("brand")).toBe(true);
    expect(isCatalogKind("model")).toBe(true);
    expect(isCatalogKind("vehicles")).toBe(false);
    expect(isCatalogKind(null)).toBe(false);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd /Users/mckazine/Desktop/emp-hr && npx vitest run tests/unit/vehicle-catalog.test.ts`
Expected: FAIL — cannot resolve `@/lib/vehicle-catalog`.

- [ ] **Step 3: Implement the service**

`lib/vehicle-catalog.ts`:
```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

export { PermissionDeniedError } from "./permissions";

/**
 * Admin-managed vehicle catalogs: types (ประเภท), brands (ยี่ห้อ) and models
 * (รุ่น, each belonging to a brand). Same two-layer pattern as lib/vehicles.ts
 * on the `vehicles` permission resource: `requireCan` first (read → read,
 * add → create, rename / activate / deactivate → update), then writes go
 * through the service-role client. Entries are never deleted — deactivate
 * them; vehicles keep their reference and pickers hide inactive entries.
 * Renaming a brand or model updates the legacy `vehicles.brand` / `.model`
 * text through DB triggers (migration 20260928090000).
 */

export const CATALOG_KINDS = ["type", "brand", "model"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

const TABLES: Record<CatalogKind, string> = {
  type: "vehicle_types",
  brand: "vehicle_brands",
  model: "vehicle_models",
};

export const CATALOG_LABELS: Record<CatalogKind, string> = {
  type: "ประเภทรถ",
  brand: "ยี่ห้อรถ",
  model: "รุ่นรถ",
};

export interface CatalogItem {
  id: string;
  name: string;
  isActive: boolean;
  /** Only set for models. */
  brandId: string | null;
}

export interface VehicleCatalogs {
  types: CatalogItem[];
  brands: CatalogItem[];
  models: CatalogItem[];
}

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "vehicles", action);
}

export function isCatalogKind(value: unknown): value is CatalogKind {
  return typeof value === "string" && (CATALOG_KINDS as readonly string[]).includes(value);
}

/** Trimmed, single-spaced, non-empty name of at most 100 characters. */
export function normalizeCatalogName(raw: string, kind: CatalogKind): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error(`กรุณากรอกชื่อ${CATALOG_LABELS[kind]}`);
  if (name.length > 100) throw new Error(`ชื่อ${CATALOG_LABELS[kind]}ยาวเกินไป (ไม่เกิน 100 ตัวอักษร)`);
  return name;
}

interface CatalogRow {
  id: string;
  name: string;
  is_active: boolean;
  brand_id?: string | null;
}

function toItem(row: CatalogRow): CatalogItem {
  return { id: row.id, name: row.name, isActive: row.is_active, brandId: row.brand_id ?? null };
}

function columns(kind: CatalogKind): string {
  return kind === "model" ? "id, name, is_active, brand_id" : "id, name, is_active";
}

function writeError(kind: CatalogKind, error: { code?: string; message: string }): Error {
  if (error.code === "23505") return new Error(`มี${CATALOG_LABELS[kind]}ชื่อนี้อยู่แล้ว`);
  if (error.code === "23503") return new Error("ไม่พบยี่ห้อที่เลือก");
  return new Error(error.message);
}

async function readCatalog(supabase: SupabaseClient, kind: CatalogKind): Promise<CatalogItem[]> {
  const { data, error } = await supabase.from(TABLES[kind]).select(columns(kind)).order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as CatalogRow[]).map(toItem);
}

/** All three catalogs, inactive entries included. Requires `vehicles:read`. */
export async function listAllCatalogs(supabase: SupabaseClient): Promise<VehicleCatalogs> {
  await requireCan(supabase, "read");
  const [types, brands, models] = await Promise.all(CATALOG_KINDS.map((kind) => readCatalog(supabase, kind)));
  return { types, brands, models };
}

export interface CreateCatalogInput {
  name: string;
  /** Required when `kind` is `model`. */
  brandId?: string | null;
}

/** Adds an entry. Requires `vehicles:create`. */
export async function createCatalogItem(
  supabase: SupabaseClient,
  kind: CatalogKind,
  input: CreateCatalogInput
): Promise<CatalogItem> {
  await requireCan(supabase, "create");
  const name = normalizeCatalogName(input.name, kind);

  const values: Record<string, unknown> = { name };
  if (kind === "model") {
    if (!input.brandId) throw new Error("กรุณาเลือกยี่ห้อของรุ่นรถ");
    values.brand_id = input.brandId;
  }

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .insert(values)
    .select(columns(kind))
    .single();
  if (error || !data) throw error ? writeError(kind, error) : new Error(`ไม่สามารถเพิ่ม${CATALOG_LABELS[kind]}ได้`);
  return toItem(data as unknown as CatalogRow);
}

/** Renames an entry (vehicles using it pick the new name up via triggers). Requires `vehicles:update`. */
export async function renameCatalogItem(
  supabase: SupabaseClient,
  kind: CatalogKind,
  id: string,
  rawName: string
): Promise<void> {
  await requireCan(supabase, "update");
  const name = normalizeCatalogName(rawName, kind);

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .update({ name, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw writeError(kind, error);
  if (!data) throw new Error(`ไม่พบ${CATALOG_LABELS[kind]}นี้`);
}

/** Hides (or re-shows) an entry in the pickers; vehicles keep their reference. Requires `vehicles:update`. */
export async function setCatalogItemActive(
  supabase: SupabaseClient,
  kind: CatalogKind,
  id: string,
  isActive: boolean
): Promise<void> {
  await requireCan(supabase, "update");

  const { data, error } = await createServiceRoleSupabaseClient()
    .from(TABLES[kind])
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`ไม่พบ${CATALOG_LABELS[kind]}นี้`);
}
```

- [ ] **Step 4: Run the unit test and confirm it passes**

Run: `npx vitest run tests/unit/vehicle-catalog.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Write the integration-test helpers**

`tests/integration/vehicle-catalog-helpers.ts`:
```ts
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

export interface SeededCatalog {
  typeId: string;
  typeName: string;
  brandId: string;
  brandName: string;
  modelId: string;
  modelName: string;
}

/**
 * Find-or-create a type / brand / model by exact name (service role, local DB
 * only). Reusing names across calls keeps tests that pass fixed labels like
 * "Toyota" from tripping the case-insensitive unique indexes.
 */
export async function seedCatalog(
  names: { typeName?: string; brandName?: string; modelName?: string } = {}
): Promise<SeededCatalog> {
  const admin = createServiceRoleSupabaseClient();
  const typeName = names.typeName ?? "กระบะ";
  const brandName = names.brandName ?? "Toyota";
  const modelName = names.modelName ?? "Hilux";

  async function findOrCreate(table: string, name: string, extra: Record<string, unknown> = {}) {
    let query = admin.from(table).select("id").eq("name", name);
    for (const [key, value] of Object.entries(extra)) query = query.eq(key, value as string);
    const found = await query.maybeSingle();
    if (found.error) throw found.error;
    if (found.data) return found.data.id as string;
    const created = await admin.from(table).insert({ name, ...extra }).select("id").single();
    if (created.error || !created.data) throw created.error ?? new Error(`seed ${table} failed`);
    return created.data.id as string;
  }

  const typeId = await findOrCreate("vehicle_types", typeName);
  const brandId = await findOrCreate("vehicle_brands", brandName);
  const modelId = await findOrCreate("vehicle_models", modelName, { brand_id: brandId });
  return { typeId, typeName, brandId, brandName, modelId, modelName };
}
```

- [ ] **Step 5b: Let the shared `adminSession` helper grant any resource**

In `tests/integration/fuel-helpers.ts` change the import line `import type { Action } from "@/lib/permissions";` to `import type { Action, Resource } from "@/lib/permissions";` and the `adminSession` signature to:
```ts
export async function adminSession(grants: Array<[resource: Resource, action: Action]>) {
```
(behaviour unchanged; it only widens the accepted resources, so existing fuel tests still type-check).

- [ ] **Step 6: Write the failing integration test**

`tests/integration/vehicle-catalog.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  createCatalogItem,
  listAllCatalogs,
  PermissionDeniedError,
  renameCatalogItem,
  setCatalogItemActive,
} from "@/lib/vehicle-catalog";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { adminSession, ownerSession, unique } from "./fuel-helpers";

/** Integration tests for lib/vehicle-catalog.ts against the local Supabase. */

describe("catalog CRUD", () => {
  it("creates a brand and a model under it, and lists them", async () => {
    const { supabase } = await ownerSession();
    const brand = await createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") });
    const model = await createCatalogItem(supabase, "model", { name: unique("รุ่น"), brandId: brand.id });
    expect(model.brandId).toBe(brand.id);

    const catalogs = await listAllCatalogs(supabase);
    expect(catalogs.brands.some((b) => b.id === brand.id)).toBe(true);
    expect(catalogs.models.find((m) => m.id === model.id)?.brandId).toBe(brand.id);
  });

  it("requires a brand for a model", async () => {
    const { supabase } = await ownerSession();
    await expect(createCatalogItem(supabase, "model", { name: unique("รุ่น") })).rejects.toThrow(
      "กรุณาเลือกยี่ห้อของรุ่นรถ"
    );
  });

  it("rejects duplicate names case-insensitively, but allows the same model name under another brand", async () => {
    const { supabase } = await ownerSession();
    const name = unique("Brand");
    const brandA = await createCatalogItem(supabase, "brand", { name });
    await expect(createCatalogItem(supabase, "brand", { name: name.toUpperCase() })).rejects.toThrow(
      "มียี่ห้อรถชื่อนี้อยู่แล้ว"
    );
    const brandB = await createCatalogItem(supabase, "brand", { name: unique("Brand") });
    const modelName = unique("Model");
    await createCatalogItem(supabase, "model", { name: modelName, brandId: brandA.id });
    await expect(createCatalogItem(supabase, "model", { name: modelName, brandId: brandA.id })).rejects.toThrow(
      "มีรุ่นรถชื่อนี้อยู่แล้ว"
    );
    await expect(createCatalogItem(supabase, "model", { name: modelName, brandId: brandB.id })).resolves.toBeDefined();
  });

  it("deactivates and reactivates an entry", async () => {
    const { supabase } = await ownerSession();
    const type = await createCatalogItem(supabase, "type", { name: unique("ประเภท") });
    await setCatalogItemActive(supabase, "type", type.id, false);
    expect((await listAllCatalogs(supabase)).types.find((t) => t.id === type.id)?.isActive).toBe(false);
    await setCatalogItemActive(supabase, "type", type.id, true);
    expect((await listAllCatalogs(supabase)).types.find((t) => t.id === type.id)?.isActive).toBe(true);
  });

  it("renaming a brand or model updates the label on vehicles that use it", async () => {
    const { supabase } = await ownerSession();
    const admin = createServiceRoleSupabaseClient();
    const brand = await createCatalogItem(supabase, "brand", { name: unique("เดิม") });
    const model = await createCatalogItem(supabase, "model", { name: unique("รุ่นเดิม"), brandId: brand.id });
    const type = await createCatalogItem(supabase, "type", { name: unique("ประเภท") });

    const inserted = await admin
      .from("vehicles")
      .insert({ license_plate: unique("ทท"), brand_id: brand.id, model_id: model.id, type_id: type.id })
      .select("id, brand, model")
      .single();
    expect(inserted.error).toBeNull();
    expect(inserted.data).toMatchObject({ brand: brand.name, model: model.name });

    const newBrand = unique("ใหม่");
    const newModel = unique("รุ่นใหม่");
    await renameCatalogItem(supabase, "brand", brand.id, newBrand);
    await renameCatalogItem(supabase, "model", model.id, newModel);

    const after = await admin.from("vehicles").select("brand, model").eq("id", inserted.data!.id).single();
    expect(after.data).toEqual({ brand: newBrand, model: newModel });
  });

  it("refuses a vehicle whose model belongs to a different brand", async () => {
    const { supabase } = await ownerSession();
    const admin = createServiceRoleSupabaseClient();
    const brandA = await createCatalogItem(supabase, "brand", { name: unique("A") });
    const brandB = await createCatalogItem(supabase, "brand", { name: unique("B") });
    const modelOfB = await createCatalogItem(supabase, "model", { name: unique("M"), brandId: brandB.id });
    const { error } = await admin
      .from("vehicles")
      .insert({ license_plate: unique("ทท"), brand_id: brandA.id, model_id: modelOfB.id });
    expect(error?.code).toBe("23503");
  });
});

describe("catalog permissions", () => {
  it("denies an Admin with no vehicles grants", async () => {
    const { supabase } = await adminSession([]);
    await expect(listAllCatalogs(supabase)).rejects.toThrow(PermissionDeniedError);
    await expect(createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") })).rejects.toThrow(PermissionDeniedError);
  });

  it("lets an Admin with vehicles:read list but not create or rename", async () => {
    const { supabase: owner } = await ownerSession();
    const brand = await createCatalogItem(owner, "brand", { name: unique("ยี่ห้อ") });
    const { supabase } = await adminSession([["vehicles", "read"]]);
    expect((await listAllCatalogs(supabase)).brands.some((b) => b.id === brand.id)).toBe(true);
    await expect(createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") })).rejects.toThrow(PermissionDeniedError);
    await expect(renameCatalogItem(supabase, "brand", brand.id, unique("ใหม่"))).rejects.toThrow(PermissionDeniedError);
  });

  it("lets an Admin with vehicles:create and vehicles:update write", async () => {
    const { supabase } = await adminSession([
      ["vehicles", "read"],
      ["vehicles", "create"],
      ["vehicles", "update"],
    ]);
    const brand = await createCatalogItem(supabase, "brand", { name: unique("ยี่ห้อ") });
    await renameCatalogItem(supabase, "brand", brand.id, unique("เปลี่ยน"));
    await setCatalogItemActive(supabase, "brand", brand.id, false);
  });
});
```

- [ ] **Step 7: Run and confirm the integration tests pass**

Run: `npx vitest run tests/integration/vehicle-catalog.test.ts`
Expected: PASS. (They exercise the migration from Task 1 and the service from Step 3; if a test fails on the trigger or FK, fix the migration, re-run `npx supabase db reset` locally, and re-run.)

- [ ] **Step 8: Commit**

```bash
git add lib/vehicle-catalog.ts tests/unit/vehicle-catalog.test.ts tests/integration/vehicle-catalog-helpers.ts tests/integration/vehicle-catalog.test.ts tests/integration/fuel-helpers.ts
git commit -m "feat(vehicles): admin catalog service for types, brands and models

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```

---

### Task 3: `lib/vehicles.ts` uses catalog ids

**Files:**
- Modify: `EMP/lib/vehicles.ts`
- Modify: `EMP/tests/integration/vehicles.test.ts`

- [ ] **Step 1: Update the existing integration test first (it will fail until Step 3)**

In `tests/integration/vehicles.test.ts`:

1. Add the import after the existing imports:
```ts
import { seedCatalog } from "./vehicle-catalog-helpers";
```
2. Replace the whole `minimalInput` function (lines 86–95) with:
```ts
async function minimalInput(
  overrides: { brand?: string; model?: string; licensePlate?: string } = {}
): Promise<CreateVehicleInput> {
  const catalog = await seedCatalog({
    brandName: overrides.brand ?? "Toyota",
    modelName: overrides.model ?? "Hilux",
  });
  return {
    brandId: catalog.brandId,
    modelId: catalog.modelId,
    typeId: catalog.typeId,
    licensePlate: overrides.licensePlate ?? uniquePlate("กก"),
    taxExpiryDate: "2027-01-01",
    insuranceExpiryDate: "2027-01-01",
  };
}
```
3. Make every call site await it. Run:
```bash
cd /Users/mckazine/Desktop/emp-hr
sed -i '' 's/minimalInput(/await minimalInput(/g' tests/integration/vehicles.test.ts
sed -i '' 's/^async function await minimalInput(/async function minimalInput(/' tests/integration/vehicles.test.ts
```
4. Confirm: `grep -n "minimalInput" tests/integration/vehicles.test.ts | head -5` shows the definition as `async function minimalInput(` and call sites as `await minimalInput(`.

- [ ] **Step 2: Add tests for the new behaviour** (append inside the file, at the end):
```ts
describe("vehicle catalog references", () => {
  it("returns the type name and keeps brand/model text in sync", async () => {
    const owner = await ownerClient();
    const vehicle = await createVehicle(owner, await minimalInput({ brand: "Mitsubishi", model: "Triton" }));
    expect(vehicle.brand).toBe("Mitsubishi");
    expect(vehicle.model).toBe("Triton");
    expect(vehicle.typeName).toBe("กระบะ");
  });

  it("rejects a model that does not belong to the chosen brand", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    const other = await seedCatalog({ brandName: "Nissan", modelName: "Navara" });
    await expect(createVehicle(owner, { ...input, modelId: other.modelId })).rejects.toThrow(
      "รุ่นรถไม่ตรงกับยี่ห้อที่เลือก"
    );
  });

  it("requires type, brand and model", async () => {
    const owner = await ownerClient();
    const input = await minimalInput();
    await expect(createVehicle(owner, { ...input, typeId: "" })).rejects.toThrow("กรุณาเลือกประเภทรถ");
    await expect(createVehicle(owner, { ...input, brandId: "" })).rejects.toThrow("กรุณาเลือกยี่ห้อรถ");
    await expect(createVehicle(owner, { ...input, modelId: "" })).rejects.toThrow("กรุณาเลือกรุ่นรถ");
  });
});
```

- [ ] **Step 3: Run and confirm it fails**

Run: `npx vitest run tests/integration/vehicles.test.ts`
Expected: FAIL (TypeScript-level or runtime: `brandId` not used by `createVehicle`).

- [ ] **Step 4: Update `lib/vehicles.ts`**

Replace the section from `export const VEHICLE_TYPES` through `requireVehicleFields` (lines 24–103) with:

```ts
export interface Vehicle {
  id: string;
  /** Legacy text, kept in sync with the catalog by DB triggers. */
  brand: string;
  model: string;
  licensePlate: string;
  brandId: string | null;
  modelId: string | null;
  typeId: string | null;
  /** Null for a vehicle that predates the type catalog and has no type set. */
  typeName: string | null;
  taxExpiryDate: string | null;
  insuranceExpiryDate: string | null;
  isActive: boolean;
  assignedEmployeeId: string | null;
}

const VEHICLE_COLUMNS =
  "id, brand, model, license_plate, brand_id, model_id, type_id, tax_expiry_date, insurance_expiry_date, is_active, assigned_employee_id, vehicle_types ( name )";

interface VehicleRow {
  id: string;
  brand: string;
  model: string;
  license_plate: string;
  brand_id: string | null;
  model_id: string | null;
  type_id: string | null;
  tax_expiry_date: string | null;
  insurance_expiry_date: string | null;
  is_active: boolean;
  assigned_employee_id: string | null;
  vehicle_types: { name: string } | { name: string }[] | null;
}

function toVehicle(row: VehicleRow): Vehicle {
  const type = Array.isArray(row.vehicle_types) ? row.vehicle_types[0] : row.vehicle_types;
  return {
    id: row.id,
    brand: row.brand,
    model: row.model,
    licensePlate: row.license_plate,
    brandId: row.brand_id,
    modelId: row.model_id,
    typeId: row.type_id,
    typeName: type?.name ?? null,
    taxExpiryDate: row.tax_expiry_date,
    insuranceExpiryDate: row.insurance_expiry_date,
    isActive: row.is_active,
    assignedEmployeeId: row.assigned_employee_id,
  };
}

export interface CreateVehicleInput {
  brandId: string;
  modelId: string;
  typeId: string;
  licensePlate: string;
  taxExpiryDate?: string | null;
  insuranceExpiryDate?: string | null;
}

export type UpdateVehicleInput = CreateVehicleInput;

function requireVehicleFields(input: CreateVehicleInput) {
  const licensePlate = input.licensePlate.trim();

  if (!input.brandId) throw new Error("กรุณาเลือกยี่ห้อรถ");
  if (!input.modelId) throw new Error("กรุณาเลือกรุ่นรถ");
  if (!input.typeId) throw new Error("กรุณาเลือกประเภทรถ");
  if (!licensePlate) throw new Error("กรุณากรอกทะเบียนรถ");

  return { licensePlate };
}

/** Maps a failed insert/update to a Thai message; `fallback` is used for unknown errors. */
function vehicleWriteError(error: { code?: string; message: string } | null, fallback: string): Error {
  if (error?.code === "23505") return new Error("ทะเบียนรถนี้ถูกใช้งานอยู่แล้ว");
  if (error?.code === "23503") {
    return new Error(
      error.message.includes("vehicles_brand_model_fk")
        ? "รุ่นรถไม่ตรงกับยี่ห้อที่เลือก"
        : "ไม่พบประเภท ยี่ห้อ หรือรุ่นที่เลือก"
    );
  }
  return new Error(error?.message ?? fallback);
}
```

Then update `createVehicle`'s insert and error handling (replace from `const { brand, model, licensePlate } = requireVehicleFields(input);` to the end of that function):
```ts
  const { licensePlate } = requireVehicleFields(input);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("vehicles")
    .insert({
      license_plate: licensePlate,
      brand_id: input.brandId,
      model_id: input.modelId,
      type_id: input.typeId,
      tax_expiry_date: input.taxExpiryDate ?? null,
      insurance_expiry_date: input.insuranceExpiryDate ?? null,
    })
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    throw vehicleWriteError(error, "ไม่สามารถเพิ่มรถได้");
  }

  return toVehicle(data as unknown as VehicleRow);
}
```
and `updateVehicle`'s body likewise (replace from `const { brand, model, licensePlate } = requireVehicleFields(input);` to its end):
```ts
  const { licensePlate } = requireVehicleFields(input);

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("vehicles")
    .update({
      license_plate: licensePlate,
      brand_id: input.brandId,
      model_id: input.modelId,
      type_id: input.typeId,
      tax_expiry_date: input.taxExpiryDate ?? null,
      insurance_expiry_date: input.insuranceExpiryDate ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(VEHICLE_COLUMNS)
    .single();

  if (error || !data) {
    throw vehicleWriteError(error, "ไม่พบรถคันนี้");
  }

  return toVehicle(data as unknown as VehicleRow);
}
```
In every other function in the file that ends with `return toVehicle(data as VehicleRow);` (`listVehicles`, `getVehicle`, `assignVehicle`, `unassignVehicle`) change the cast to `as unknown as VehicleRow` (and `((data ?? []) as unknown as VehicleRow[]).map(toVehicle)` in `listVehicles`), because the embedded `vehicle_types` select no longer matches the plain row type.

- [ ] **Step 5: Run the vehicle tests**

Run: `npx vitest run tests/integration/vehicles.test.ts tests/integration/repairs.test.ts tests/unit`
Expected: PASS. (`tests/integration/vehicles.test.ts` has ~25 tests, all green; the raw-insert RLS test still passes because `vehicle_type` is now nullable and unchecked.)

- [ ] **Step 6: Commit**

```bash
git add lib/vehicles.ts tests/integration/vehicles.test.ts
git commit -m "feat(vehicles): vehicles reference catalog ids for type, brand and model

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```
(The admin UI still imports the removed `VEHICLE_TYPES`; `npm run build` would fail until Task 5. That is expected — do not run a build between Tasks 3 and 5.)

---

### Task 4: Admin catalog page

**Files:**
- Create: `EMP/app/admin/vehicles/catalog/actions.ts`
- Create: `EMP/app/admin/vehicles/catalog/catalog-section.tsx`
- Create: `EMP/app/admin/vehicles/catalog/page.tsx`

- [ ] **Step 1: Server actions**

`app/admin/vehicles/catalog/actions.ts`:
```ts
"use server";

import { revalidatePath } from "next/cache";
import {
  createCatalogItem,
  isCatalogKind,
  renameCatalogItem,
  setCatalogItemActive,
  CATALOG_LABELS,
} from "@/lib/vehicle-catalog";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/** Server Actions behind /admin/vehicles/catalog — thin wrappers around lib/vehicle-catalog.ts. */

export interface CatalogActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function revalidate() {
  revalidatePath("/admin/vehicles/catalog");
  revalidatePath("/admin/vehicles");
}

export async function createCatalogItemAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  if (!isCatalogKind(kind)) return { error: "ไม่พบประเภทรายการ" };
  const supabase = await createServerActionSupabaseClient();
  try {
    const item = await createCatalogItem(supabase, kind, {
      name: formData.get("name")?.toString() ?? "",
      brandId: formData.get("brandId")?.toString() || null,
    });
    revalidate();
    return { notice: `เพิ่ม${CATALOG_LABELS[kind]} "${item.name}" เรียบร้อยแล้ว` };
  } catch (err) {
    return { error: errorMessage(err, `ไม่สามารถเพิ่ม${CATALOG_LABELS[kind]}ได้`) };
  }
}

export async function renameCatalogItemAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  const id = formData.get("id")?.toString() ?? "";
  if (!isCatalogKind(kind) || !id) return { error: "ไม่พบรายการ" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await renameCatalogItem(supabase, kind, id, formData.get("name")?.toString() ?? "");
    revalidate();
    return { notice: "แก้ไขชื่อเรียบร้อยแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถแก้ไขชื่อได้") };
  }
}

export async function setCatalogItemActiveAction(
  _prev: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  const kind = formData.get("kind")?.toString();
  const id = formData.get("id")?.toString() ?? "";
  const active = formData.get("active")?.toString() === "yes";
  if (!isCatalogKind(kind) || !id) return { error: "ไม่พบรายการ" };
  const supabase = await createServerActionSupabaseClient();
  try {
    await setCatalogItemActive(supabase, kind, id, active);
    revalidate();
    return { notice: active ? "เปิดใช้งานแล้ว" : "ปิดใช้งานแล้ว" };
  } catch (err) {
    return { error: errorMessage(err, "ไม่สามารถเปลี่ยนสถานะได้") };
  }
}
```

- [ ] **Step 2: The section component (one client component reused for all three catalogs)**

`app/admin/vehicles/catalog/catalog-section.tsx`:
```tsx
"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { CatalogItem, CatalogKind } from "@/lib/vehicle-catalog";
import {
  createCatalogItemAction,
  renameCatalogItemAction,
  setCatalogItemActiveAction,
  type CatalogActionState,
} from "./actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Plus } from "lucide-react";
import { toast } from "sonner";

const initialState: CatalogActionState = {};

function useToast(state: CatalogActionState, onSuccess?: () => void) {
  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      if (onSuccess) queueMicrotask(onSuccess);
    } else if (state.error) {
      toast.error(state.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.notice, state.error]);
}

export function CatalogSection({
  kind,
  title,
  items,
  brands,
  canCreate,
  canUpdate,
}: {
  kind: CatalogKind;
  title: string;
  items: CatalogItem[];
  /** Needed for models: the brand picker and the brand label on each row. */
  brands: CatalogItem[];
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createCatalogItemAction, initialState);
  useToast(state, () => formRef.current?.reset());

  return (
    <section className="admin-panel flex flex-col gap-4 p-4">
      <h2 className="text-lg font-semibold">{title}</h2>

      {canCreate && (
        <form ref={formRef} action={action} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          {kind === "model" && (
            <NativeSelect name="brandId" required defaultValue="" aria-label="ยี่ห้อ">
              <NativeSelectOption value="" disabled>
                เลือกยี่ห้อ
              </NativeSelectOption>
              {brands
                .filter((b) => b.isActive)
                .map((b) => (
                  <NativeSelectOption key={b.id} value={b.id}>
                    {b.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
          <Input name="name" required placeholder={`ชื่อ${title}`} className="max-w-xs" />
          <Button type="submit" disabled={pending}>
            <Plus /> {pending ? "กำลังเพิ่ม..." : "เพิ่ม"}
          </Button>
        </form>
      )}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">ยังไม่มีรายการ</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <CatalogRow
              key={item.id}
              kind={kind}
              item={item}
              brandName={kind === "model" ? brands.find((b) => b.id === item.brandId)?.name : undefined}
              canUpdate={canUpdate}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function CatalogRow({
  kind,
  item,
  brandName,
  canUpdate,
}: {
  kind: CatalogKind;
  item: CatalogItem;
  brandName?: string;
  canUpdate: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [renameState, renameAction, renamePending] = useActionState(renameCatalogItemAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setCatalogItemActiveAction, initialState);
  useToast(renameState, () => setEditing(false));
  useToast(activeState);

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-b-0">
      {editing ? (
        <form action={renameAction} className="flex flex-1 flex-wrap items-center gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={item.id} />
          <Input name="name" defaultValue={item.name} required className="max-w-xs" />
          <Button type="submit" size="sm" disabled={renamePending}>
            {renamePending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>
            ยกเลิก
          </Button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{item.name}</span>
          {brandName && <span className="text-sm text-muted-foreground">({brandName})</span>}
          {item.isActive ? <Badge variant="secondary">เปิดใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}
        </div>
      )}

      {canUpdate && !editing && (
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
            แก้ไขชื่อ
          </Button>
          <form action={activeAction}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="active" value={item.isActive ? "no" : "yes"} />
            <Button type="submit" size="sm" variant="outline" disabled={activePending}>
              {item.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}
            </Button>
          </form>
        </div>
      )}
    </li>
  );
}
```

- [ ] **Step 3: The page**

`app/admin/vehicles/catalog/page.tsx`:
```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAllCatalogs, PermissionDeniedError } from "@/lib/vehicle-catalog";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CatalogSection } from "./catalog-section";

export const metadata = {
  title: "ประเภท ยี่ห้อ และรุ่นรถ",
};

export default async function VehicleCatalogPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "vehicles", "create", grants);
  const canUpdate = canPerform(profile, "vehicles", "update", grants);

  let catalogs;
  try {
    catalogs = await listAllCatalogs(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ประเภท ยี่ห้อ และรุ่นรถ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            คุณไม่มีสิทธิ์ดูข้อมูลรถบริษัท กรุณาขอให้เจ้าของระบบให้สิทธิ์
            <code>vehicles:read</code> ในหน้าสิทธิ์การเข้าถึง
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
          <p className="admin-eyebrow">
            <Link href="/admin/vehicles" className="hover:underline">รถบริษัท</Link> / ประเภท ยี่ห้อ และรุ่น
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">ประเภท ยี่ห้อ และรุ่นรถ</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            รายการที่ใช้เลือกตอนเพิ่มหรือแก้ไขรถ ปิดใช้งานเพื่อซ่อนจากตัวเลือก (รถที่ใช้อยู่จะไม่ถูกกระทบ)
          </p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <CatalogSection
          kind="type"
          title="ประเภทรถ"
          items={catalogs.types}
          brands={catalogs.brands}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
        <CatalogSection
          kind="brand"
          title="ยี่ห้อรถ"
          items={catalogs.brands}
          brands={catalogs.brands}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
        <CatalogSection
          kind="model"
          title="รุ่นรถ"
          items={catalogs.models}
          brands={catalogs.brands}
          canCreate={canCreate}
          canUpdate={canUpdate}
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Type-check just these files**

Run: `cd /Users/mckazine/Desktop/emp-hr && npx tsc --noEmit -p . 2>&1 | grep "vehicles/catalog" || echo "no catalog type errors"`
Expected: `no catalog type errors` (errors in the not-yet-updated vehicle forms are expected and fixed in Task 5).

- [ ] **Step 5: Commit**

```bash
git add app/admin/vehicles/catalog
git commit -m "feat(vehicles): admin page to manage vehicle types, brands and models

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```

---

### Task 5: Vehicle forms use the catalog dropdowns

**Files:**
- Create: `EMP/app/admin/vehicles/vehicle-catalog-fields.tsx`
- Modify: `EMP/app/admin/vehicles/actions.ts`, `create-vehicle-form.tsx`, `vehicle-row.tsx`, `page.tsx`

- [ ] **Step 1: Shared dropdown fields**

`app/admin/vehicles/vehicle-catalog-fields.tsx`:
```tsx
"use client";

import { useState } from "react";
import type { VehicleCatalogs } from "@/lib/vehicle-catalog";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export interface CatalogDefaults {
  typeId?: string | null;
  brandId?: string | null;
  modelId?: string | null;
}

/** Type / brand / model pickers. Models are filtered by the chosen brand; inactive entries show only if already selected. */
export function VehicleCatalogFields({
  catalogs,
  defaults = {},
}: {
  catalogs: VehicleCatalogs;
  defaults?: CatalogDefaults;
}) {
  const [brandId, setBrandId] = useState(defaults.brandId ?? "");
  const [modelId, setModelId] = useState(defaults.modelId ?? "");
  const visible = <T extends { id: string; isActive: boolean }>(items: T[], current?: string | null) =>
    items.filter((item) => item.isActive || item.id === current);

  const models = visible(catalogs.models, modelId).filter((m) => m.brandId === brandId);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="brandId">ยี่ห้อ</Label>
          <NativeSelect
            id="brandId"
            name="brandId"
            required
            value={brandId}
            onChange={(event) => {
              setBrandId(event.target.value);
              setModelId("");
            }}
          >
            <NativeSelectOption value="" disabled>
              เลือกยี่ห้อ
            </NativeSelectOption>
            {visible(catalogs.brands, defaults.brandId).map((b) => (
              <NativeSelectOption key={b.id} value={b.id}>
                {b.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="modelId">รุ่น</Label>
          <NativeSelect
            id="modelId"
            name="modelId"
            required
            value={modelId}
            onChange={(event) => setModelId(event.target.value)}
            disabled={!brandId}
          >
            <NativeSelectOption value="" disabled>
              {brandId ? "เลือกรุ่น" : "เลือกยี่ห้อก่อน"}
            </NativeSelectOption>
            {models.map((m) => (
              <NativeSelectOption key={m.id} value={m.id}>
                {m.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="typeId">ประเภทรถ</Label>
        <NativeSelect id="typeId" name="typeId" required defaultValue={defaults.typeId ?? ""}>
          <NativeSelectOption value="" disabled>
            เลือกประเภท
          </NativeSelectOption>
          {visible(catalogs.types, defaults.typeId).map((t) => (
            <NativeSelectOption key={t.id} value={t.id}>
              {t.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
    </>
  );
}
```
Note: a disabled `<select>` is not submitted, but `modelId` is required only once a brand is picked, which enables it — the browser's `required` check keeps the form from submitting with no model.

- [ ] **Step 2: `actions.ts` — read ids**

In `app/admin/vehicles/actions.ts`: delete `VEHICLE_TYPES,` and `type VehicleType,` from the import list, and replace `readVehicleInput` (lines 30–44) with:
```ts
function readVehicleInput(formData: FormData): CreateVehicleInput {
  const str = (key: string) => formData.get(key)?.toString().trim() || null;

  return {
    brandId: formData.get("brandId")?.toString() ?? "",
    modelId: formData.get("modelId")?.toString() ?? "",
    typeId: formData.get("typeId")?.toString() ?? "",
    licensePlate: formData.get("licensePlate")?.toString().trim() ?? "",
    taxExpiryDate: str("taxExpiryDate"),
    insuranceExpiryDate: str("insuranceExpiryDate"),
  };
}
```
The success notice in `createVehicleAction` keeps working (`vehicle.brand` / `vehicle.model` are still returned).

- [ ] **Step 3: `create-vehicle-form.tsx`**

Change the import `import { VEHICLE_TYPES, VEHICLE_TYPE_LABELS } from "@/lib/vehicles";` to:
```tsx
import type { VehicleCatalogs } from "@/lib/vehicle-catalog";
import { VehicleCatalogFields } from "./vehicle-catalog-fields";
```
Remove the now-unused `NativeSelect, NativeSelectOption` import. Change the signature to `export function CreateVehicleForm({ catalogs }: { catalogs: VehicleCatalogs }) {`. Replace the first two `grid` blocks (the brand/model inputs and the licensePlate + vehicleType block) with:
```tsx
          <VehicleCatalogFields catalogs={catalogs} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="licensePlate">ทะเบียนรถ</Label>
            <Input id="licensePlate" name="licensePlate" required />
          </div>
```
(keep the tax/insurance date grid and the rest unchanged).

- [ ] **Step 4: `vehicle-row.tsx`**

Replace `import { VEHICLE_TYPES, VEHICLE_TYPE_LABELS } from "@/lib/vehicles";` with:
```tsx
import type { VehicleCatalogs } from "@/lib/vehicle-catalog";
import { VehicleCatalogFields } from "./vehicle-catalog-fields";
```
Remove the `NativeSelect, NativeSelectOption` import **only if** nothing else in the file uses it — it does (the assign-employee picker), so **keep it**. Add `catalogs` to the props (`catalogs: VehicleCatalogs;` in both the destructuring and the type). Change the type line to `{vehicle.typeName ?? "ไม่ระบุประเภท"}`:
```tsx
          <p className="text-xs text-muted-foreground">{vehicle.typeName ?? "ไม่ระบุประเภท"}</p>
```
Replace the edit form's first two grid blocks (brand/model inputs, and licensePlate + vehicleType) with:
```tsx
                  <VehicleCatalogFields
                    catalogs={catalogs}
                    defaults={{ typeId: vehicle.typeId, brandId: vehicle.brandId, modelId: vehicle.modelId }}
                  />
                  <div className="flex flex-col gap-1">
                    <Label>ทะเบียนรถ</Label>
                    <Input name="licensePlate" defaultValue={vehicle.licensePlate} required />
                  </div>
```

- [ ] **Step 5: `page.tsx`**

Add `import { listAllCatalogs } from "@/lib/vehicle-catalog";` and `import Link from "next/link";` and `import { Button } from "@/components/ui/button";`. After the `employees` best-effort block add:
```tsx
  const catalogs = await listAllCatalogs(supabase);
```
Change the header action to:
```tsx
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/vehicles/catalog" />}>
            จัดการประเภท/ยี่ห้อ/รุ่น
          </Button>
          {canCreate && <CreateVehicleForm catalogs={catalogs} />}
        </div>
```
and pass `catalogs={catalogs}` to each `<VehicleRow ... />`.

- [ ] **Step 6: Type-check, lint and run all emp-hr unit tests**

Run:
```bash
cd /Users/mckazine/Desktop/emp-hr
npx tsc --noEmit -p . 2>&1 | grep -E "app/admin/vehicles|lib/vehicle" || echo "no vehicle type errors"
npx eslint app/admin/vehicles lib/vehicle-catalog.ts lib/vehicles.ts
npx vitest run tests/unit
```
Expected: `no vehicle type errors`, eslint clean, unit tests PASS.

- [ ] **Step 7: Manual check in the browser**

```bash
npm run dev
```
Sign in as an owner → `/admin/vehicles/catalog`: add a type, a brand, a model under it; rename one; deactivate one. Go to `/admin/vehicles` → "เพิ่มรถ": the model dropdown is empty until a brand is chosen, then shows only that brand's models; create a vehicle; edit it; confirm the card shows `brand model` and the type name. Stop the dev server.

- [ ] **Step 8: Commit**

```bash
git add app/admin/vehicles
git commit -m "feat(vehicles): pick type, brand and model from the catalog in the vehicle forms

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```

---

### Task 6: `GET /api/employee-app/vehicle/mine`

**Files:**
- Modify: `EMP/lib/fuel/app-issues.ts` (export `latestOdometer`)
- Create: `EMP/lib/my-vehicle.ts`
- Create: `EMP/app/api/employee-app/vehicle/mine/route.ts`
- Create: `EMP/tests/unit/my-vehicle.test.ts`
- Create: `EMP/tests/integration/my-vehicle-route.test.ts`

- [ ] **Step 1: Export `latestOdometer`**

In `lib/fuel/app-issues.ts` change `async function latestOdometer(` to `export async function latestOdometer(`.

- [ ] **Step 2: Write the failing unit test for the pure summary**

`tests/unit/my-vehicle.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { summarizeYearRepairs } from "@/lib/my-vehicle";

const row = (repair_date: string, status: string, cost: number | string) => ({ repair_date, status, cost });

describe("summarizeYearRepairs", () => {
  it("counts and sums only approved repairs dated in the given year", () => {
    const rows = [
      row("2026-01-05", "approved", 450),
      row("2026-09-08", "approved", "1,850.50".replace(",", "")),
      row("2026-03-01", "pending", 999),
      row("2026-04-01", "rejected", 999),
      row("2026-05-01", "cancelled", 999),
      row("2025-12-31", "approved", 5000),
    ];
    expect(summarizeYearRepairs(rows, "2026")).toEqual({ yearCount: 2, yearCost: 2300.5 });
  });

  it("returns zeros when nothing qualifies", () => {
    expect(summarizeYearRepairs([], "2026")).toEqual({ yearCount: 0, yearCost: 0 });
    expect(summarizeYearRepairs([row("2025-06-01", "approved", 100)], "2026")).toEqual({ yearCount: 0, yearCost: 0 });
  });

  it("rounds to satang so float noise does not leak", () => {
    const rows = [row("2026-02-01", "approved", 0.1), row("2026-02-02", "approved", 0.2)];
    expect(summarizeYearRepairs(rows, "2026").yearCost).toBe(0.3);
  });
});
```

- [ ] **Step 3: Run it and confirm it fails**

Run: `npx vitest run tests/unit/my-vehicle.test.ts`
Expected: FAIL — cannot resolve `@/lib/my-vehicle`.

- [ ] **Step 4: Implement `lib/my-vehicle.ts`**

```ts
import { latestOdometer } from "./fuel/app-issues";
import { bangkokToday } from "./repairs";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Employee App "My vehicle" (docs/superpowers/specs/2026-09-25-my-vehicle-real-data-design.md):
 * the caller's assigned vehicle with the latest odometer and its repair
 * history in one payload. Keyed by the `personId` of a verified Employee App
 * token, service-role reads (same posture as lib/repairs.ts). Repair history
 * is the vehicle's, so it includes requests filed by earlier drivers.
 */

export interface MyVehicleRepairItem {
  id: string;
  requestNo: number;
  itemName: string;
  description: string;
  /** `YYYY-MM-DD` (Bangkok). */
  repairDate: string;
  status: string;
  cost: number;
}

export interface MyVehicle {
  id: string;
  licensePlate: string;
  brand: string;
  model: string;
  type: string | null;
  assignedTo: string | null;
  taxExpiryDate: string | null;
  insuranceExpiryDate: string | null;
  lastOdometer: number | null;
  lastOdometerAt: string | null;
  repairs: {
    yearCount: number;
    yearCost: number;
    recent: MyVehicleRepairItem[];
  };
}

const RECENT_REPAIRS = 20;

interface YearRow {
  repair_date: string;
  status: string;
  cost: number | string;
}

/** Approved repairs dated in `year` (`"2026"`): how many, and the total baht (rounded to satang). */
export function summarizeYearRepairs(rows: YearRow[], year: string): { yearCount: number; yearCost: number } {
  const counted = rows.filter((r) => r.status === "approved" && r.repair_date.startsWith(`${year}-`));
  const total = counted.reduce((sum, r) => sum + Number(r.cost), 0);
  return { yearCount: counted.length, yearCost: Math.round(total * 100) / 100 };
}

interface VehicleRow {
  id: string;
  license_plate: string;
  brand: string;
  model: string;
  tax_expiry_date: string | null;
  insurance_expiry_date: string | null;
  vehicle_types: { name: string } | { name: string }[] | null;
}

interface RecentRow {
  id: string;
  request_no: number | string;
  item_name: string;
  description: string;
  repair_date: string;
  status: string;
  cost: number | string;
}

/** The active vehicle assigned to `personId`, or null when there is none. */
export async function getMyVehicle(personId: string, now: Date = new Date()): Promise<MyVehicle | null> {
  const admin = createServiceRoleSupabaseClient();

  const { data, error } = await admin
    .from("vehicles")
    .select("id, license_plate, brand, model, tax_expiry_date, insurance_expiry_date, vehicle_types ( name )")
    .eq("assigned_employee_id", personId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const vehicle = data as unknown as VehicleRow;

  const year = bangkokToday(now).slice(0, 4);
  const [person, odometer, yearRows, recentRows] = await Promise.all([
    admin.from("people").select("first_name, last_name").eq("id", personId).maybeSingle(),
    latestOdometer(vehicle.id),
    admin
      .from("repair_requests")
      .select("repair_date, status, cost")
      .eq("vehicle_id", vehicle.id)
      .eq("status", "approved")
      .gte("repair_date", `${year}-01-01`)
      .lte("repair_date", `${year}-12-31`),
    admin
      .from("repair_requests")
      .select("id, request_no, item_name, description, repair_date, status, cost")
      .eq("vehicle_id", vehicle.id)
      .order("repair_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(RECENT_REPAIRS),
  ]);
  if (person.error) throw new Error(person.error.message);
  if (yearRows.error) throw new Error(yearRows.error.message);
  if (recentRows.error) throw new Error(recentRows.error.message);

  const type = Array.isArray(vehicle.vehicle_types) ? vehicle.vehicle_types[0] : vehicle.vehicle_types;

  return {
    id: vehicle.id,
    licensePlate: vehicle.license_plate,
    brand: vehicle.brand,
    model: vehicle.model,
    type: type?.name ?? null,
    assignedTo: person.data ? `${person.data.first_name} ${person.data.last_name}`.trim() : null,
    taxExpiryDate: vehicle.tax_expiry_date,
    insuranceExpiryDate: vehicle.insurance_expiry_date,
    lastOdometer: odometer?.odometer ?? null,
    lastOdometerAt: odometer?.at ?? null,
    repairs: {
      ...summarizeYearRepairs((yearRows.data ?? []) as YearRow[], year),
      recent: ((recentRows.data ?? []) as RecentRow[]).map((r) => ({
        id: r.id,
        requestNo: Number(r.request_no),
        itemName: r.item_name,
        description: r.description,
        repairDate: r.repair_date,
        status: r.status,
        cost: Number(r.cost),
      })),
    },
  };
}
```

- [ ] **Step 5: Run the unit test and confirm it passes**

Run: `npx vitest run tests/unit/my-vehicle.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: The route**

`app/api/employee-app/vehicle/mine/route.ts`:
```ts
import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { handleFuelRouteError } from "@/lib/fuel/app-route";
import { getMyVehicle } from "@/lib/my-vehicle";

export const runtime = "nodejs";

/** The caller's assigned vehicle with odometer and repair history; `{ data: null }` when none is assigned. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await getMyVehicle(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
```

- [ ] **Step 7: Write the integration test**

`tests/integration/my-vehicle-route.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { GET as mineRoute } from "@/app/api/employee-app/vehicle/mine/route";
import { signEmployeeAppAccessToken } from "@/lib/employee-app-auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { seedPerson, seedVehicle, unique } from "./fuel-helpers";

/** HTTP contract of GET /api/employee-app/vehicle/mine. Local Supabase only. */
const URL_ = "http://localhost/api/employee-app/vehicle/mine";
const admin = () => createServiceRoleSupabaseClient();

const authed = (token: string) => new Request(URL_, { headers: { authorization: `Bearer ${token}` } });

async function assign(vehicleId: string, personId: string) {
  const { error } = await admin().from("vehicles").update({ assigned_employee_id: personId }).eq("id", vehicleId);
  if (error) throw error;
}

async function seedRepairType() {
  const { data, error } = await admin().from("repair_types").insert({ name: unique("ซ่อม") }).select("id").single();
  if (error || !data) throw error ?? new Error("seed repair type failed");
  return data.id as string;
}

async function seedRepair(opts: {
  personId: string;
  vehicleId: string;
  typeId: string;
  status: string;
  cost: number;
  repairDate: string;
  itemName?: string;
}) {
  const { error } = await admin().from("repair_requests").insert({
    person_id: opts.personId,
    vehicle_id: opts.vehicleId,
    repair_type_id: opts.typeId,
    item_name: opts.itemName ?? "ยางแตก",
    description: "ทดสอบ",
    status: opts.status,
    cost: opts.cost,
    repair_date: opts.repairDate,
  });
  if (error) throw error;
}

describe("GET /vehicle/mine", () => {
  it("returns 401 without a token", async () => {
    const response = await mineRoute(new Request(URL_));
    expect(response.status).toBe(401);
  });

  it("returns data:null when no vehicle is assigned", async () => {
    const personId = await seedPerson();
    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: null });
  });

  it("returns the assigned vehicle with catalog names, no odometer and empty repairs", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    expect(data).toMatchObject({
      id: vehicleId,
      brand: "Isuzu",
      model: "D-Max",
      lastOdometer: null,
      lastOdometerAt: null,
      repairs: { yearCount: 0, yearCost: 0, recent: [] },
    });
    expect(data.assignedTo).toContain("ทดสอบ");
  });

  it("counts only approved repairs of the current year but lists recent ones of any status", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);
    const typeId = await seedRepairType();
    const year = new Date().getFullYear();

    await seedRepair({ personId, vehicleId, typeId, status: "approved", cost: 450, repairDate: `${year}-01-10` });
    await seedRepair({ personId, vehicleId, typeId, status: "pending", cost: 999, repairDate: `${year}-01-11` });
    await seedRepair({ personId, vehicleId, typeId, status: "approved", cost: 5000, repairDate: `${year - 1}-12-31` });

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    expect(data.repairs.yearCount).toBe(1);
    expect(data.repairs.yearCost).toBe(450);
    expect(data.repairs.recent).toHaveLength(3);
    expect(data.repairs.recent[0]).toMatchObject({ repairDate: `${year}-01-11`, status: "pending", cost: 999 });
  });

  it("returns the latest fuel odometer", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle();
    await assign(vehicleId, personId);
    const { data: fuelType } = await admin().from("fuel_types").insert({ name: unique("ดีเซล") }).select("id").single();
    const { data: depot } = await admin()
      .from("fuel_depots")
      .insert({ name: unique("คลัง"), fuel_type_id: fuelType!.id, capacity_litres: 1000, low_stock_litres: 10, opening_balance_litres: 100 })
      .select("id")
      .single();
    const { error } = await admin().from("fuel_issues").insert({
      depot_id: depot!.id,
      vehicle_id: vehicleId,
      litres: 40,
      odometer: 48210,
      issued_at: new Date().toISOString(),
    });
    expect(error).toBeNull();

    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    const { data } = await response.json();
    expect(data.lastOdometer).toBe(48210);
    expect(typeof data.lastOdometerAt).toBe("string");
  });

  it("ignores a retired vehicle", async () => {
    const personId = await seedPerson();
    const vehicleId = await seedVehicle(false);
    await assign(vehicleId, personId);
    const response = await mineRoute(authed(await signEmployeeAppAccessToken(personId)));
    expect(await response.json()).toEqual({ data: null });
  });
});
```
If the `fuel_depots` / `fuel_issues` insert in the odometer test fails on a NOT NULL column, copy the exact required columns from `tests/integration/fuel-helpers.ts` / `fuel-app.test.ts` (they seed depots and issues already) — the assertion at the end is what matters.

- [ ] **Step 8: Run the route tests**

Run: `npx vitest run tests/integration/my-vehicle-route.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 9: Run the whole emp-hr suite for regressions, then commit**

Run: `npx vitest run`
Expected: PASS (same count as before plus the new tests; any pre-existing failure unrelated to vehicles should be noted, not fixed here).

```bash
git add lib/fuel/app-issues.ts lib/my-vehicle.ts app/api/employee-app/vehicle tests/unit/my-vehicle.test.ts tests/integration/my-vehicle-route.test.ts
git commit -m "feat(employee-app): GET /vehicle/mine with odometer and repair history

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01FMSe1L6ogLnjYzBxCEgMdu"
```

---

## Part B — Android app (`APP`, no git)

All commands run from `/Users/mckazine/Desktop/Claude_Design/vconnect`. Kotlin sources are under `app/src/main/java/com/vsctech/v_connect/` (abbreviated `main/`), tests under `app/src/test/java/com/vsctech/v_connect/` (abbreviated `test/`).

### Task 7: Models and API call

**Files:**
- Modify: `main/data/remote/ApiModels.kt`, `main/data/remote/EmpHrApi.kt`
- Modify: `test/data/EmpHrApiTest.kt`

- [ ] **Step 1: Write the failing tests** — add inside `class EmpHrApiTest` (next to `fuelVehiclesParseNullableOdometer`):
```kotlin
    @Test fun myVehicleParsesFullPayload() = runBlocking {
        store.tokens = Tokens("a1", "r1", 0)
        server.enqueue(json(200, """{"data":{"id":"v1","licensePlate":"กข 1234","brand":"Isuzu","model":"D-Max","type":"กระบะ","assignedTo":"ทดสอบ วีคอนเนค","taxExpiryDate":"2026-11-02","insuranceExpiryDate":null,"lastOdometer":48210,"lastOdometerAt":"2026-09-20T03:12:00.000Z","repairs":{"yearCount":2,"yearCost":1850.5,"recent":[{"id":"r1","requestNo":214,"itemName":"ยางแตก","description":"ปะยาง","repairDate":"2026-09-08","status":"approved","cost":450}]}}}"""))
        val v = api.myVehicle()!!
        assertEquals("Isuzu", v.brand)
        assertEquals("กระบะ", v.type)
        assertEquals(48_210L, v.lastOdometer)
        assertNull(v.insuranceExpiryDate)
        assertEquals(2, v.repairs.yearCount)
        assertEquals(1850.5, v.repairs.yearCost, 0.001)
        assertEquals("approved", v.repairs.recent[0].status)
        val req = server.takeRequest()
        assertEquals("/api/employee-app/vehicle/mine", req.path)
        assertEquals("Bearer a1", req.getHeader("Authorization"))
    }

    @Test fun myVehicleIsNullWhenNoneAssigned() = runBlocking {
        store.tokens = Tokens("a1", "r1", 0)
        server.enqueue(json(200, """{"data":null}"""))
        assertNull(api.myVehicle())
    }

    @Test fun myVehicleToleratesMissingOptionalFields() = runBlocking {
        store.tokens = Tokens("a1", "r1", 0)
        server.enqueue(json(200, """{"data":{"id":"v2","licensePlate":"ขค 5","brand":"Toyota","model":"Hilux","type":null,"assignedTo":null,"taxExpiryDate":null,"insuranceExpiryDate":null,"lastOdometer":null,"lastOdometerAt":null,"repairs":{"yearCount":0,"yearCost":0,"recent":[]}}}"""))
        val v = api.myVehicle()!!
        assertNull(v.type)
        assertNull(v.lastOdometer)
        assertEquals(emptyList<Any>(), v.repairs.recent)
    }
```

- [ ] **Step 2: Run and confirm failure**

Run: `./gradlew :app:testDebugUnitTest --tests "com.vsctech.v_connect.data.EmpHrApiTest" 2>&1 | tail -20`
Expected: FAIL to compile — `Unresolved reference: myVehicle`.

- [ ] **Step 3: Add the models** — in `main/data/remote/ApiModels.kt`, directly after the `RepairVehicle` line (line 312):
```kotlin

/** The caller's own vehicle (GET /vehicle/mine). The whole payload is `null` when none is assigned. */
@Serializable
data class MyVehicle(
    val id: String,
    val licensePlate: String,
    val brand: String,
    val model: String,
    /** Null for a vehicle that has no type set in the catalog. */
    val type: String? = null,
    val assignedTo: String? = null,
    /** `YYYY-MM-DD`; null = not recorded. */
    val taxExpiryDate: String? = null,
    val insuranceExpiryDate: String? = null,
    val lastOdometer: Long? = null,
    val lastOdometerAt: String? = null,
    val repairs: VehicleRepairs = VehicleRepairs(),
)

/** Approved repairs of the current year plus the vehicle's latest requests of any status. */
@Serializable
data class VehicleRepairs(
    val yearCount: Int = 0,
    val yearCost: Double = 0.0,
    val recent: List<VehicleRepairItem> = emptyList(),
)

/** `status`: pending | approved | rejected | cancelled. */
@Serializable
data class VehicleRepairItem(
    val id: String,
    val requestNo: Long,
    val itemName: String,
    val description: String = "",
    /** `YYYY-MM-DD`. */
    val repairDate: String,
    val status: String,
    val cost: Double = 0.0,
)
```

- [ ] **Step 4: Add the API call** — in `main/data/remote/EmpHrApi.kt`: add `import kotlinx.serialization.builtins.nullable` next to the existing `ListSerializer` import, then add, right after `repairVehicles()` (line 161):
```kotlin

    /** The caller's assigned vehicle, or null when none is assigned. */
    suspend fun myVehicle(): MyVehicle? = execute(get("vehicle/mine"), MyVehicle.serializer().nullable)
```

- [ ] **Step 5: Run and confirm pass**

Run: `./gradlew :app:testDebugUnitTest --tests "com.vsctech.v_connect.data.EmpHrApiTest" 2>&1 | tail -20`
Expected: `BUILD SUCCESSFUL`, all `EmpHrApiTest` tests pass including the three new ones.

---

### Task 8: Document-expiry rule

**Files:**
- Modify: `main/domain/Rules.kt`
- Modify: `test/domain/RulesTest.kt`

- [ ] **Step 1: Write the failing test** — append to `test/domain/RulesTest.kt`:
```kotlin
class VehicleDocRulesTest {
    private val today = LocalDate.of(2026, 9, 25)

    @Test fun unknownWithoutDate() {
        assertEquals(DocStatus.Unknown, VehicleDocRules.status(null, today))
    }

    @Test fun okBeyondThirtyDays() {
        assertEquals(DocStatus.Ok, VehicleDocRules.status(today.plusDays(31), today))
    }

    @Test fun dueSoonWithinThirtyDaysInclusive() {
        assertEquals(DocStatus.DueSoon, VehicleDocRules.status(today.plusDays(30), today))
        assertEquals(DocStatus.DueSoon, VehicleDocRules.status(today.plusDays(1), today))
    }

    @Test fun dueSoonOnTheExpiryDay() {
        assertEquals(DocStatus.DueSoon, VehicleDocRules.status(today, today))
    }

    @Test fun expiredAfterTheDay() {
        assertEquals(DocStatus.Expired, VehicleDocRules.status(today.minusDays(1), today))
    }
}
```

- [ ] **Step 2: Run and confirm failure**

Run: `./gradlew :app:testDebugUnitTest --tests "com.vsctech.v_connect.domain.VehicleDocRulesTest" 2>&1 | tail -15`
Expected: FAIL to compile — `Unresolved reference: VehicleDocRules` / `DocStatus`.

- [ ] **Step 3: Implement** — in `main/domain/Rules.kt` add `import java.time.temporal.ChronoUnit` to the imports, and append at the end of the file:
```kotlin

// Vehicle documents ---------------------------------------------------------------------------

enum class DocStatus { Ok, DueSoon, Expired, Unknown }

/** Tax / insurance expiry. Same 30-day window as emp-hr's `lib/vehicle-expiry.ts`; the expiry day itself is still "due soon". */
object VehicleDocRules {
    const val WARNING_DAYS = 30

    fun status(expiry: LocalDate?, today: LocalDate): DocStatus {
        if (expiry == null) return DocStatus.Unknown
        val days = ChronoUnit.DAYS.between(today, expiry)
        return when {
            days < 0 -> DocStatus.Expired
            days <= WARNING_DAYS -> DocStatus.DueSoon
            else -> DocStatus.Ok
        }
    }
}
```

- [ ] **Step 4: Run and confirm pass**

Run: `./gradlew :app:testDebugUnitTest --tests "com.vsctech.v_connect.domain.VehicleDocRulesTest" 2>&1 | tail -15`
Expected: `BUILD SUCCESSFUL`, 5 tests pass.

---

### Task 9: ViewModel and screen rewrite

**Files:**
- Modify (rewrite): `main/feature/VehicleScreen.kt`

- [ ] **Step 1: Replace the whole file with**

```kotlin
package com.vsctech.v_connect.feature

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import com.vsctech.v_connect.core.designsystem.AppTopBar
import com.vsctech.v_connect.core.designsystem.Caption
import com.vsctech.v_connect.core.designsystem.CpText
import com.vsctech.v_connect.core.designsystem.Divider
import com.vsctech.v_connect.core.designsystem.Ic
import com.vsctech.v_connect.core.designsystem.IconTile
import com.vsctech.v_connect.core.designsystem.LicensePlate
import com.vsctech.v_connect.core.designsystem.Pill
import com.vsctech.v_connect.core.designsystem.PrimaryButton
import com.vsctech.v_connect.core.designsystem.ScreenScaffold
import com.vsctech.v_connect.core.designsystem.SecondaryButton
import com.vsctech.v_connect.core.designsystem.SectionLabel
import com.vsctech.v_connect.core.designsystem.SegmentedTabs
import com.vsctech.v_connect.core.designsystem.StatTile
import com.vsctech.v_connect.core.designsystem.StatusPill
import com.vsctech.v_connect.core.designsystem.VcCard
import com.vsctech.v_connect.core.designsystem.VcIcon
import com.vsctech.v_connect.data.ServerTime
import com.vsctech.v_connect.data.remote.EmpHrApi
import com.vsctech.v_connect.data.remote.FuelMonthSummary
import com.vsctech.v_connect.data.remote.MyVehicle
import com.vsctech.v_connect.domain.DocStatus
import com.vsctech.v_connect.domain.ThaiFormat
import com.vsctech.v_connect.domain.VehicleDocRules
import com.vsctech.v_connect.navigation.Route
import com.vsctech.v_connect.ui.theme.VcTheme
import kotlinx.coroutines.Job

/** The caller's assigned vehicle; `Ok(null)` when none is assigned. */
class VehicleViewModel(private val api: EmpHrApi) : ViewModel() {
    var vehicle by mutableStateOf<Load<MyVehicle?>>(Load.Loading)
        private set

    fun refresh(): Job = load(vehicle, { vehicle = it }) { api.myVehicle() }
}

@Composable
fun VehicleScreen(onBack: () -> Unit, navigate: (Route) -> Unit) {
    val vm = sessionViewModel { VehicleViewModel(it.api) }
    // Same loader as Home (HomeViewModel.fuel); only the fuel call is made here.
    val home = sessionViewModel { HomeViewModel(it.api) }
    LaunchedEffect(Unit) {
        vm.refresh()
        home.refreshFuel()
    }

    ScreenScaffold(
        topBar = { AppTopBar("รถของฉัน", "ข้อมูลรถ · เอกสาร · ประวัติซ่อมบำรุง", onBack = onBack) },
        onRefresh = {
            val a = vm.refresh()
            val b = home.refreshFuel()
            a.join()
            b.join()
        },
    ) {
        LoadContent(vm.vehicle, onRetry = { vm.refresh() }) { v ->
            if (v == null) NoVehicle(navigate) else VehicleContent(v, home.fuel.dataOrNull?.summary, navigate)
        }
    }
}

@Composable
private fun NoVehicle(navigate: (Route) -> Unit) {
    val c = VcTheme.colors
    VcCard(Modifier.fillMaxWidth(), padding = PaddingValues(24.dp)) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("ยังไม่มีรถที่ผูกกับคุณ", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Text("ติดต่อผู้ดูแลระบบเพื่อผูกรถกับบัญชีของคุณ", fontSize = 13.sp, color = c.tx2)
        }
    }
    ActionButtons(navigate)
}

@Composable
private fun ActionButtons(navigate: (Route) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        SecondaryButton("แจ้งซ่อมรถ", { navigate(Route.Repair) }, Modifier.weight(1f), icon = Ic.wrench)
        PrimaryButton("เติมน้ำมัน", { navigate(Route.Fuel) }, Modifier.weight(1f), icon = Ic.fuel)
    }
}

@Composable
private fun VehicleContent(v: MyVehicle, fuelSummary: FuelMonthSummary?, navigate: (Route) -> Unit) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    SegmentedTabs(listOf("ข้อมูลรถ", "ประวัติซ่อมบำรุง"), tab, { tab = it })
    if (tab == 0) InfoTab(v, fuelSummary, navigate) else HistoryTab(v)
}

@Composable
private fun InfoTab(v: MyVehicle, fuelSummary: FuelMonthSummary?, navigate: (Route) -> Unit) {
    val c = VcTheme.colors
    VcCard(Modifier.fillMaxWidth(), padding = PaddingValues(0.dp)) {
        Box(
            Modifier.fillMaxWidth().height(110.dp).background(Brush.linearGradient(listOf(Color(0xFF3E4147), Color(0xFF1F2023)))),
            contentAlignment = Alignment.CenterStart,
        ) {
            LicensePlate(v.licensePlate, null, Modifier.padding(14.dp), width = 148.dp, fontSize = 24.sp)
        }
        val specs = listOf(
            "ยี่ห้อ / รุ่น" to "${v.brand} ${v.model}",
            "ประเภท" to (v.type ?: "—"),
            "เลขไมล์ล่าสุด" to (v.lastOdometer?.let { "${ThaiFormat.number(it)} กม." } ?: "—"),
            "ผู้รับผิดชอบ" to (v.assignedTo ?: "—"),
        )
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            specs.chunked(2).forEach { row ->
                Row {
                    row.forEach { (l, value) ->
                        Column(Modifier.weight(1f)) {
                            Caption(l)
                            Text(value, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
    SectionLabel("เอกสารรถ")
    VcCard(Modifier.fillMaxWidth(), padding = PaddingValues(horizontal = 14.dp)) {
        ExpiryRow("ภาษีประจำปี", v.taxExpiryDate); Divider()
        ExpiryRow("พ.ร.บ. / ประกันภัย", v.insuranceExpiryDate)
    }
    VcCard(Modifier.fillMaxWidth(), onClick = { navigate(Route.Fuel) }) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            IconTile(Ic.fuel, size = 44.dp, iconSize = 22.dp)
            Column(Modifier.weight(1f)) {
                Text("น้ำมันเดือนนี้", fontSize = 13.sp, color = c.tx2)
                CpText(fuelSummaryText(fuelSummary), 20.sp)
            }
            Text("ดูทั้งหมด", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = c.ortx)
        }
    }
    ActionButtons(navigate)
}

@Composable
private fun HistoryTab(v: MyVehicle) {
    val c = VcTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        StatTile("ซ่อมปีนี้", "${v.repairs.yearCount} ครั้ง", Modifier.weight(1f), unit = "เฉพาะที่อนุมัติ", size = 20.sp)
        StatTile("ค่าใช้จ่าย", formatBaht(v.repairs.yearCost), Modifier.weight(1f), unit = "เฉพาะที่อนุมัติ", size = 20.sp)
    }
    if (v.repairs.recent.isEmpty()) {
        VcCard(Modifier.fillMaxWidth(), padding = PaddingValues(24.dp)) {
            Text("ยังไม่มีประวัติซ่อม", Modifier.fillMaxWidth(), fontSize = 14.sp, color = c.tx2)
        }
        return
    }
    VcCard(Modifier.fillMaxWidth(), padding = PaddingValues(horizontal = 14.dp)) {
        v.repairs.recent.forEachIndexed { i, r ->
            Row(Modifier.heightIn(min = 60.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                VcIcon(Ic.wrench, tint = c.tx2)
                Column(Modifier.weight(1f)) {
                    Text(r.itemName, fontWeight = FontWeight.SemiBold)
                    Caption("${ServerTime.thaiDate(r.repairDate)} · #${r.requestNo}")
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    CpText(formatBaht(r.cost), 15.sp)
                    StatusPill(repairStatus(r.status))
                }
            }
            if (i < v.repairs.recent.lastIndex) Divider()
        }
    }
}

@Composable
private fun ExpiryRow(title: String, expiry: String?) {
    val c = VcTheme.colors
    val date = expiry?.let { ServerTime.date(it) }
    val status = VehicleDocRules.status(date, ServerTime.today())
    Row(Modifier.heightIn(min = 60.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        VcIcon(Ic.file, tint = c.tx2)
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            Caption(if (date == null) "ยังไม่ได้ระบุวันหมดอายุ" else "หมดอายุ ${ThaiFormat.date(date)}")
        }
        when (status) {
            DocStatus.Ok -> Pill("ปกติ", c.oksoft, c.ok)
            DocStatus.DueSoon -> Pill("ใกล้หมด", c.warnsoft, c.warn)
            DocStatus.Expired -> Pill("หมดอายุแล้ว", c.badsoft, c.bad)
            DocStatus.Unknown -> Pill("ไม่ได้ระบุ", c.panel2, c.tx2)
        }
    }
}
```
Check while typing it in that `FuelMonthSummary` lives in `data.remote` (it is what `home.fuel.dataOrNull?.summary` yields; `fuelSummaryText` takes `FuelMonthSummary?`). If the compiler reports a different package for it, fix the import — nothing else changes.

- [ ] **Step 2: Compile**

Run: `./gradlew :app:compileDebugKotlin 2>&1 | tail -30`
Expected: `BUILD SUCCESSFUL`. Likely fixes if it isn't: an import path (`FuelMonthSummary`, `Status`/`StatusPill` are in `core.designsystem`), or `mutableStateOf` (imported above). Fix and re-run until green.

- [ ] **Step 3: Full unit-test run**

Run: `./gradlew :app:testDebugUnitTest 2>&1 | tail -20`
Expected: `BUILD SUCCESSFUL`, all tests pass (existing + 3 API tests + 5 rule tests).

---

### Task 10: End-to-end verification in the emulator

**Files:** none (verification only).

- [ ] **Step 1: Point the app at a backend that has the new endpoint and catalogs.** Ask the user before doing this — see Task 11 for the hosted-DB migration. For a fully local check instead: run emp-hr locally (`npm run dev` in `EMP`, against LOCAL Supabase with the migration applied) and build the app with `-PempHrBaseUrl=http://10.0.2.2:3000` (the emulator's alias for the host machine).

- [ ] **Step 2: Prepare data.** In `/admin/vehicles` create a vehicle from the catalog dropdowns (e.g., ยี่ห้อ Isuzu / รุ่น D-Max / ประเภท กระบะ, with a tax date ~10 days out and an insurance date next year) and assign it to the test employee (phone `0899990001`, password `test1234`, per memory note). Optionally log a fuel issue with an odometer and add a repair request for the vehicle from the app's แจ้งซ่อม screen, approve it in `/admin/repairs`.

- [ ] **Step 3: Run the app and check both states.**
  ```bash
  ./gradlew :app:installDebug
  ```
  Open รถของฉัน:
  - **With a vehicle:** plate, "Isuzu D-Max", ประเภท กระบะ, odometer (or "—"), owner name; tax pill shows "ใกล้หมด", insurance "ปกติ"; the fuel card shows real litres; the history tab shows real counts and the repair rows with status pills; no "[รูปรถ]", no sample numbers, no "sample" badge in the top bar.
  - **Without a vehicle:** unassign it in admin, pull to refresh: the "ยังไม่มีรถที่ผูกกับคุณ" card shows and the two action buttons still work.
  - **Error state:** stop the backend, pull to refresh with no cached data (reopen the screen): the error card with "ลองใหม่" shows.

- [ ] **Step 4: Report** what was verified and, honestly, anything that was not (e.g., no emulator available).

---

### Task 11: Apply to the hosted database (only with explicit user approval)

The app's real backend uses the hosted Supabase configured in `EMP/.env.local`. **Do not run this task without the user saying to.**

- [ ] **Step 1: Ask the user to back up / approve**, then check what the backfill will produce (read-only, SQL editor or `psql`):
```sql
select count(*) as vehicles,
       count(distinct lower(btrim(brand))) as distinct_brands,
       count(distinct (lower(btrim(brand)), lower(btrim(model)))) as distinct_models
from public.vehicles;
```
- [ ] **Step 2: Apply** the single migration file `supabase/migrations/20260928090000_vehicle_catalog.sql` the way this project applies migrations to hosted (per `README.md`: CLI `supabase db push`, or paste into the SQL editor — SQL-editor runs do not update CLI migration history).
- [ ] **Step 3: Verify:**
```sql
select count(*) filter (where type_id is null) as no_type,
       count(*) filter (where brand_id is null) as no_brand,
       count(*) filter (where model_id is null) as no_model
from public.vehicles;
```
Expected: all zeros. Any non-zero row needs a manual fix in `/admin/vehicles` (edit the vehicle and pick from the catalog).
- [ ] **Step 4: Deploy the emp-hr code** (the new endpoint and admin pages) however the project deploys, then run Task 10 against it.

---

## Self-review

**Spec coverage**
- Part 1 backend: catalog tables + backfill + triggers + RLS (Task 1); catalog service + tests (Task 2); vehicles use ids (Task 3); admin CRUD page (Task 4); dropdown forms (Task 5). ✔
- Part 2 endpoint: `vehicle/mine` with all fields, `data:null`, repairs summary/recent, odometer reuse, tests for none / prior-year / no odometer / retired (Task 6). ✔
- Part 3 Android: models + API + tests (7); document rule + tests (8); ViewModel + screen with loading/error/empty/two tabs (9); emulator verification with test account for both states (10). ✔
- Hosted migration is gated on the user (11). ✔

**Placeholder scan:** no TBD/TODO; every code step has full code. The two places that say "if the compiler/DB complains, adjust X" name the exact thing to adjust (an import path; NOT NULL columns to copy from a named helper file).

**Type consistency:** `CatalogKind`/`CatalogItem`/`VehicleCatalogs`/`listAllCatalogs`/`createCatalogItem`/`renameCatalogItem`/`setCatalogItemActive`/`isCatalogKind`/`CATALOG_LABELS` are defined in Task 2 and used identically in Tasks 4–5. `CreateVehicleInput` (`brandId`, `modelId`, `typeId`, `licensePlate`, dates) is defined in Task 3 and used in Tasks 3 and 5; `Vehicle.typeName/typeId/brandId/modelId` used in Task 5. `MyVehicle` field names match between `lib/my-vehicle.ts`, the route test, the Kotlin `MyVehicle`/`VehicleRepairs`/`VehicleRepairItem`, and the screen. `DocStatus`/`VehicleDocRules` match between Tasks 8 and 9.

## Deviations from the spec (found while reading the code; the spec should be amended to match)

1. **Repair status vocabulary.** The spec said repairs count when `status = 'done'`. Repairs are now approval requests (`pending | approved | rejected | cancelled`, migration `20260926110000`), so year count/cost use **`approved`**, and the history tiles are labelled "เฉพาะที่อนุมัติ".
2. **`type` can be null** in the endpoint/`MyVehicle` (a vehicle with no catalog type), shown as "—".
3. **Admin catalog page uses three stacked sections, not tabs** (simpler, no client tab state).
4. **Legacy columns:** `brand`/`model` text is kept and synced by DB triggers (so fuel/repair labels keep working untouched); `vehicle_type` is left as an unused nullable legacy column and its check constraint is dropped. Dropping the legacy columns is a later cleanup.
5. **Catalog deactivation is allowed even when vehicles use the entry** (no hard delete at all), matching the spec's final wording.
6. **`supabase/bootstrap.sql`** (a one-shot snapshot for fresh projects) is intentionally not regenerated here; it would need the new migration appended if that workflow is used.
