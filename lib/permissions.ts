import type { SupabaseClient } from "@supabase/supabase-js";
import { NotOwnerError } from "./admins";
import { getCurrentProfile, type Profile } from "./auth";

/**
 * Ticket 05: the Permission Matrix (CONTEXT.md: "The set of grants an
 * Owner assigns to a given Admin, expressed per resource x per CRUD
 * action"). This module is the *only* place the grant-check decision is
 * made — resources 07/08/10 (Employees, Website Content, Company
 * Settings) call `canPerform`/`hasPermission` here before acting, rather
 * than re-deriving the rule themselves.
 *
 * Split in two, per the spec's testing decision ("lib/permissions.ts's
 * core grant-check logic should also have narrow, fast unit tests for its
 * pure decision logic... separate from the database-backed integration
 * tests, since that logic has no I/O"):
 *
 * 1. Pure decision logic (`hasPermission`, `canPerform`) — no I/O, given
 *    a snapshot of matrix rows, answers allow/deny. Unit-tested in
 *    tests/unit/permissions.test.ts.
 * 2. Service-layer I/O (`listPermissionMatrix`, `setPermissionGrant`) —
 *    Owner-exclusive reads/writes of the matrix itself, gated the same
 *    two-layer way as lib/admins.ts: `requireOwner()` in application code,
 *    plus the `permission_grants_owner_*` RLS policies (migration
 *    20260915060200_permission_matrix.sql) as a real second gate, since
 *    these functions route their `permission_grants` queries through the
 *    *caller's own* authenticated client, not a service-role client.
 *    Integration-tested in tests/integration/permissions.test.ts.
 *
 * Note what this ticket deliberately does NOT build: nothing here is
 * wired into Employees/Website Content/Company Settings CRUD yet — those
 * resources don't exist. `canPerform` is ready for tickets 07/08/10 to
 * call once they do.
 */

export const RESOURCES = [
  "employees",
  "website_content",
  "company_settings",
  "departments",
  "vehicles",
  "worksites",
  "fuel_stock",
  "fuel_records",
  "leave",
  "repairs",
  "expenses",
  "supplies",
  "attendance_corrections",
  "audit_logs",
] as const;

export const ACTIONS = ["create", "read", "update", "delete"] as const;

export type Resource = (typeof RESOURCES)[number];
export type Action = (typeof ACTIONS)[number];

export interface PermissionGrant {
  admin_id: string;
  resource: Resource;
  action: Action;
  granted: boolean;
}

export interface PermissionPreset {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface PermissionPresetGrant {
  preset_id: number;
  resource: Resource;
  action: Action;
  granted: boolean;
}

/**
 * Pure grant-check: given a snapshot of matrix rows (`grants` — typically
 * every row from `permission_grants`, for one or many Admins), does
 * `adminId` have `action` on `resource`?
 *
 * A missing row (no matching `admin_id`/`resource`/`action` in `grants`)
 * is treated identically to an explicit `granted: false` row — "not
 * granted" is the default, matching the migration's comment on why no
 * default-false rows are seeded when an Admin is created. This also
 * covers "unknown admin id": an id that never appears in `grants` simply
 * never has a matching row, so it falls through to `false` the same way.
 *
 * Deliberately does NOT special-case Owners — a caller with an Owner's id
 * would just fail to find a row and get `false`. The Owner short-circuit
 * belongs to `canPerform` below, which has access to the caller's role;
 * this function only ever answers "what does the matrix say," per the
 * spec's "Permission enforcement point" decision.
 */
export function hasPermission(
  adminId: string,
  resource: Resource,
  action: Action,
  grants: readonly PermissionGrant[]
): boolean {
  const row = grants.find(
    (g) =>
      g.admin_id === adminId && g.resource === resource && g.action === action
  );

  return row?.granted ?? false;
}

/**
 * The wrapper every future resource's CRUD (tickets 07/08/10) should
 * actually call: checks `profile.role === "owner"` first (CONTEXT.md:
 * "Owners are not subject to the permission matrix; they always have full
 * CRUD everywhere") and only consults the matrix via `hasPermission` for
 * an Admin. A `null` profile (no signed-in user) is always denied.
 */
export function canPerform(
  profile: Profile | null,
  resource: Resource,
  action: Action,
  grants: readonly PermissionGrant[]
): boolean {
  if (!profile || !profile.is_active || profile.must_change_password) {
    return false;
  }

  if (profile.role === "owner") {
    return true;
  }

  return hasPermission(profile.id, resource, action, grants);
}

/**
 * Fetches the currently signed-in Admin's own grants (all resource x
 * action rows that have been explicitly set for them) — what tickets
 * 07/08/10 call before invoking `canPerform` to check the current caller's
 * own request. Works for any signed-in Admin (not Owner-gated), since an
 * Admin checking their own permissions isn't "viewing the permission
 * matrix" in the Owner-UI sense — routed through the caller's own client,
 * relying on the `permission_grants_self_select` RLS policy (migration
 * 20260915061500_permission_grants_admin_self_select.sql), which only ever
 * returns rows where `admin_id = auth.uid()`. This function is meant to be
 * called for the current Admin caller — `canPerform` short-circuits Owners
 * before they'd ever need this. (If an Owner does call it, Postgres RLS
 * policies are permissive and OR together, so the pre-existing
 * `permission_grants_owner_select` policy — "Owner sees everything" — wins
 * over this narrower one; it does not return an empty array.)
 */
export async function getOwnGrants(
  supabase: SupabaseClient
): Promise<PermissionGrant[]> {
  const { data, error } = await supabase
    .from("permission_grants")
    .select(PERMISSION_GRANT_COLUMNS);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as PermissionGrant[];
}

/**
 * Thrown by `requirePermission` below when the caller lacks the grant for
 * a resource/action. One shared class for all three permission-matrix-
 * gated resources (Employees, Website Content, Company Settings) — a
 * post-hoc fix for a code-review finding: each resource module originally
 * defined its own same-named `PermissionDeniedError` class independently,
 * which had already drifted (different constructor signatures) and meant
 * `instanceof PermissionDeniedError` silently returned `false` across
 * module boundaries instead of erroring. Each resource module re-exports
 * this one class, so existing `import { PermissionDeniedError } from
 * "@/lib/employees"` (etc.) call sites are unaffected.
 */
export class PermissionDeniedError extends Error {
  constructor(resource: Resource, action: Action) {
    super(`คุณไม่มีสิทธิ์ ${action} ${resource}`);
    this.name = "PermissionDeniedError";
  }
}

export class PasswordChangeRequiredError extends Error {
  constructor() {
    super("คุณต้องเปลี่ยนรหัสผ่านชั่วคราวก่อนใช้งานต่อ");
    this.name = "PasswordChangeRequiredError";
  }
}

/**
 * The shared gate every resource module's CRUD calls before touching its
 * table: reads the caller's profile + (for an Admin) their own grants,
 * and throws `PermissionDeniedError` if `canPerform` denies. Consolidates
 * what `lib/employees.ts`'s `requireCan`, `lib/website-content.ts`'s
 * `requireGrant`, and `lib/company-settings.ts`'s `requirePermission` each
 * reimplemented identically — same fix as the shared error class above.
 */
export async function requirePermission(
  supabase: SupabaseClient,
  resource: Resource,
  action: Action
): Promise<Profile | null> {
  const profile = await getCurrentProfile(supabase);
  if (profile?.must_change_password) {
    throw new PasswordChangeRequiredError();
  }
  const grants =
    profile && profile.role !== "owner" ? await getOwnGrants(supabase) : [];

  if (!canPerform(profile, resource, action, grants)) {
    throw new PermissionDeniedError(resource, action);
  }

  return profile;
}

async function requireOwner(supabase: SupabaseClient): Promise<Profile> {
  const profile = await getCurrentProfile(supabase);

  if (!profile || profile.role !== "owner") {
    throw new NotOwnerError();
  }

  return profile;
}

const PERMISSION_GRANT_COLUMNS = "admin_id, resource, action, granted";

/**
 * Lists every row of the permission matrix (every Admin x resource x
 * action grant that has ever been explicitly set), for the Owner-only
 * matrix UI. Rows that were never toggled simply don't appear — the UI
 * (and `hasPermission`) treat that absence as `false`, so a freshly
 * created Admin with zero rows here renders as "all denied" rather than
 * erroring, per this ticket's acceptance criterion.
 *
 * Routed through the caller's own client (not service-role), so
 * `permission_grants_owner_select` is a real RLS gate, not just
 * documentation — see the module docstring.
 */
export async function listPermissionMatrix(
  supabase: SupabaseClient
): Promise<PermissionGrant[]> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("permission_grants")
    .select(PERMISSION_GRANT_COLUMNS);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as PermissionGrant[];
}

/**
 * Sets a single (admin, resource, action) cell to `granted` — the "toggle
 * a cell" acceptance criterion. An upsert rather than a plain update, so
 * the very first toggle for a given cell (no row yet, since none are
 * seeded on Admin creation) still works instead of silently no-op'ing on
 * a missing row.
 *
 * Routed through the caller's own client: `permission_grants_owner_insert`
 * / `_update` are the real gate, and both additionally require `admin_id`
 * to reference a `role = 'admin'` profiles row, so this can never be used
 * to create a matrix row for an Owner.
 */
export async function setPermissionGrant(
  supabase: SupabaseClient,
  adminId: string,
  resource: Resource,
  action: Action,
  granted: boolean
): Promise<PermissionGrant> {
  await requireOwner(supabase);

  const { data, error } = await supabase
    .from("permission_grants")
    .upsert(
      {
        admin_id: adminId,
        resource,
        action,
        granted,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "admin_id,resource,action" }
    )
    .select(PERMISSION_GRANT_COLUMNS)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as PermissionGrant;
}

export async function listPermissionPresets(
  supabase: SupabaseClient
): Promise<PermissionPreset[]> {
  await requireOwner(supabase);
  const { data, error } = await supabase
    .from("permission_presets")
    .select("id, name, description, created_at, updated_at")
    .order("id");
  if (error) throw new Error(error.message);
  return (data ?? []) as PermissionPreset[];
}

export async function listPermissionPresetGrants(
  supabase: SupabaseClient
): Promise<PermissionPresetGrant[]> {
  await requireOwner(supabase);
  const { data, error } = await supabase
    .from("permission_preset_grants")
    .select("preset_id, resource, action, granted");
  if (error) throw new Error(error.message);
  return (data ?? []) as PermissionPresetGrant[];
}

export async function createPermissionPreset(
  supabase: SupabaseClient,
  nameInput: string,
  descriptionInput?: string | null
): Promise<PermissionPreset> {
  await requireOwner(supabase);
  const name = nameInput.trim();
  const description = descriptionInput?.trim() || null;
  if (!name || name.length > 80) throw new Error("ชื่อชุดสิทธิ์ต้องมีความยาว 1-80 ตัวอักษร");
  if (description && description.length > 240) throw new Error("คำอธิบายต้องมีความยาวไม่เกิน 240 ตัวอักษร");
  const { data, error } = await supabase
    .from("permission_presets")
    .insert({ name, description })
    .select("id, name, description, created_at, updated_at")
    .single();
  if (error) throw new Error(error.code === "23505" ? "มีชื่อชุดสิทธิ์นี้แล้ว" : error.message);
  return data as PermissionPreset;
}

export async function assignPermissionPreset(
  supabase: SupabaseClient,
  adminId: string,
  presetId: number
): Promise<void> {
  await requireOwner(supabase);
  const [presetResult, grantsResult] = await Promise.all([
    supabase.from("permission_presets").select("id").eq("id", presetId).maybeSingle(),
    supabase.from("permission_preset_grants").select("resource, action, granted").eq("preset_id", presetId),
  ]);
  if (presetResult.error) throw new Error(presetResult.error.message);
  if (!presetResult.data) throw new Error("ไม่พบชุดสิทธิ์นี้");
  if (grantsResult.error) throw new Error(grantsResult.error.message);

  const presetGrants = (grantsResult.data ?? []) as Pick<PermissionPresetGrant, "resource" | "action" | "granted">[];
  const resolved = RESOURCES.flatMap((resource) => ACTIONS.map((action) => ({
    admin_id: adminId,
    resource,
    action,
    granted: presetGrants.find((grant) => grant.resource === resource && grant.action === action)?.granted ?? false,
    updated_at: new Date().toISOString(),
  })));
  const { error: grantError } = await supabase.from("permission_grants").upsert(resolved, { onConflict: "admin_id,resource,action" });
  if (grantError) throw new Error(grantError.message);
  const { data, error } = await supabase.from("profiles")
    .update({ permission_preset_id: presetId })
    .eq("id", adminId).eq("role", "admin").select("id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("ไม่พบบัญชีผู้ดูแลระบบนี้");
}

export async function setPermissionPresetGrant(
  supabase: SupabaseClient,
  presetId: number,
  resource: Resource,
  action: Action,
  granted: boolean
): Promise<void> {
  await requireOwner(supabase);
  const now = new Date().toISOString();
  const { error } = await supabase.from("permission_preset_grants").upsert(
    { preset_id: presetId, resource, action, granted, updated_at: now },
    { onConflict: "preset_id,resource,action" }
  );
  if (error) throw new Error(error.message);

  const { data: admins, error: adminsError } = await supabase
    .from("profiles").select("id").eq("role", "admin").eq("permission_preset_id", presetId);
  if (adminsError) throw new Error(adminsError.message);
  if (!admins?.length) return;
  const { error: syncError } = await supabase.from("permission_grants").upsert(
    admins.map(({ id }) => ({ admin_id: id, resource, action, granted, updated_at: now })),
    { onConflict: "admin_id,resource,action" }
  );
  if (syncError) throw new Error(syncError.message);
}
