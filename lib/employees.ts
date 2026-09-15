import type { SupabaseClient } from "@supabase/supabase-js";
import { canPerform, getOwnGrants, type Action } from "./permissions";
import { getCurrentProfile, type Profile } from "./auth";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Ticket 07: Employee CRUD — the first resource actually gated *by* the
 * permission matrix end to end (Employees per CONTEXT.md: "A data record
 * managed (CRUD) by Owners/Admins... Has no login/account of its own
 * here").
 *
 * Enforcement is two layers, per the spec's "Permission enforcement point"
 * decision ("every service-layer function... checks the permission matrix
 * first, and RLS policies on the underlying tables enforce the same rule
 * as a second layer — the service layer is not the only gate"):
 *
 * 1. Application code: every exported function here calls `requireCan`
 *    first, which reads the caller's own profile + grants and calls
 *    `canPerform` (lib/permissions.ts, ticket 05) before touching the
 *    database at all. A denial throws `PermissionDeniedError`.
 * 2. RLS: `requireCan`'s own read of `permission_grants` — and
 *    `listEmployees`/`getEmployee` below — go through the *caller's own*
 *    authenticated client, so the `employees_select` policy (migration
 *    20260915063000_employee_crud.sql, "requires `employees:read`") is a
 *    real second gate for reads. Even if `requireCan` had a bug, or an
 *    Admin queried `supabase.from("employees").select(...)` directly, RLS
 *    still denies it without a `read` grant.
 *
 * `createEmployee`/`updateEmployee`/`deleteEmployee` are different: they
 * perform the actual write through the **service-role client**, once
 * `requireCan` has already authorized the specific action via the
 * caller's own session. This isn't a shortcut — it's forced by a genuine
 * Postgres RLS behavior that isn't obvious up front: UPDATE and DELETE
 * both require the target row to also be visible under the table's
 * *SELECT* policy (not just the UPDATE/DELETE policy's own USING clause),
 * because the executor must be able to "see" a row to modify or remove
 * it; INSERT has the same requirement for its RETURNING clause. Since
 * `employees_select` requires `employees:read` specifically, an Admin
 * granted e.g. only `employees:update` (no `read` — a legitimate,
 * independently-grantable combination per user story 22) would have
 * every caller's-own-client UPDATE silently match zero rows, even though
 * the `employees_update` policy's own USING/CHECK correctly evaluates to
 * `true` for them. Verified empirically against the local instance: see
 * this ticket's `## Comments` in .scratch/hr-back-office/issues/07-*.md.
 *
 * This routes around that Postgres limitation without weakening the
 * "bypass the service layer, get blocked by RLS" guarantee: the RLS
 * policies themselves are unchanged, so an Admin who skips this module
 * and issues `supabase.from("employees").update(...)` directly with
 * *their own* client is still denied exactly as before (blocked by
 * `employees_update`'s WITH CHECK if they lack the grant, or by the same
 * SELECT-visibility quirk if they have the action grant but not `read` —
 * either way, denied). The service-role client only appears here *after*
 * `requireCan` has independently re-derived the same allow/deny decision
 * RLS would make, mirroring `lib/admins.ts`'s precedent of using
 * service-role for the specific operations RLS categorically can't
 * reach — this is one of those operations, just not an Auth-API one.
 */
export class PermissionDeniedError extends Error {
  constructor(action: Action) {
    super(`You do not have permission to ${action} Employees.`);
    this.name = "PermissionDeniedError";
  }
}

/**
 * Reads the caller's own profile + (for an Admin) their own
 * `permission_grants` rows, and checks `canPerform` for the `employees`
 * resource. Throws `PermissionDeniedError` before any Employee-table query
 * runs if denied — application-level gate #1.
 *
 * Only fetches grants for an Admin: an Owner's request never needs them
 * (`canPerform` short-circuits `profile.role === "owner"` before ever
 * consulting `grants`), so skipping `getOwnGrants` for Owners avoids a
 * pointless round trip.
 */
async function requireCan(
  supabase: SupabaseClient,
  action: Action
): Promise<Profile> {
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    throw new PermissionDeniedError(action);
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);

  if (!canPerform(profile, "employees", action, grants)) {
    throw new PermissionDeniedError(action);
  }

  return profile;
}

export interface Employee {
  id: string;
  name: string;
  position: string;
  email: string | null;
  phone: string | null;
  start_date: string | null;
  created_at: string;
  updated_at: string;
}

const EMPLOYEE_COLUMNS =
  "id, name, position, email, phone, start_date, created_at, updated_at";

export interface CreateEmployeeInput {
  name: string;
  position: string;
  email?: string | null;
  phone?: string | null;
  startDate?: string | null;
}

/**
 * Creates a new Employee record. Requires `employees:create` (Owner always
 * passes; an Admin needs the grant) — user story 17.
 */
export async function createEmployee(
  supabase: SupabaseClient,
  input: CreateEmployeeInput
): Promise<Employee> {
  await requireCan(supabase, "create");

  const name = input.name.trim();
  const position = input.position.trim();

  if (!name) {
    throw new Error("Name is required.");
  }
  if (!position) {
    throw new Error("Position is required.");
  }

  // Service-role client: see the module docstring — RETURNING on INSERT
  // needs the SELECT policy (`employees:read`), which a caller granted
  // only `employees:create` may not have. `requireCan` above already
  // authorized this specific write.
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("employees")
    .insert({
      name,
      position,
      email: input.email ?? null,
      phone: input.phone ?? null,
      start_date: input.startDate ?? null,
    })
    .select(EMPLOYEE_COLUMNS)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as Employee;
}

/**
 * Lists every Employee record. Requires `employees:read` — user story 18.
 */
export async function listEmployees(
  supabase: SupabaseClient
): Promise<Employee[]> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("employees")
    .select(EMPLOYEE_COLUMNS)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []) as Employee[];
}

/**
 * Reads a single Employee's full record. Requires `employees:read` — user
 * story 19. Returns `null` (rather than throwing) when the id doesn't
 * exist / isn't visible, distinct from a permission denial, which always
 * throws.
 */
export async function getEmployee(
  supabase: SupabaseClient,
  id: string
): Promise<Employee | null> {
  await requireCan(supabase, "read");

  const { data, error } = await supabase
    .from("employees")
    .select(EMPLOYEE_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return (data as Employee | null) ?? null;
}

export interface UpdateEmployeeInput {
  name?: string;
  position?: string;
  email?: string | null;
  phone?: string | null;
  startDate?: string | null;
}

/**
 * Updates an Employee's record. Requires `employees:update` — user story
 * 20. Per user story 22, an Admin with only `read` (no `update`) is denied
 * here even though `getEmployee`/`listEmployees` succeed for them — the two
 * actions are independently gated, not all-or-nothing.
 */
export async function updateEmployee(
  supabase: SupabaseClient,
  id: string,
  input: UpdateEmployeeInput
): Promise<Employee> {
  await requireCan(supabase, "update");

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw new Error("Name is required.");
    }
    patch.name = name;
  }
  if (input.position !== undefined) {
    const position = input.position.trim();
    if (!position) {
      throw new Error("Position is required.");
    }
    patch.position = position;
  }
  if (input.email !== undefined) {
    patch.email = input.email;
  }
  if (input.phone !== undefined) {
    patch.phone = input.phone;
  }
  if (input.startDate !== undefined) {
    patch.start_date = input.startDate;
  }

  // Service-role client: see the module docstring — UPDATE requires the
  // SELECT policy (`employees:read`) on top of `employees_update`'s own
  // USING/CHECK, which a caller granted only `employees:update` may not
  // have. `requireCan` above already authorized this specific write.
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("employees")
    .update(patch)
    .eq("id", id)
    .select(EMPLOYEE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Employee record not found.");
  }

  return data as Employee;
}

/**
 * Ticket 11: reads the *caller's own* linked Employee record (name,
 * position only — this is a "who am I" display, not the full Employee
 * detail view `getEmployee` provides), for rendering on their own profile
 * view (`/admin`). Returns `null` when `profile.employee_id` is unset —
 * distinct from "denied," since there's nothing to deny: an unlinked
 * account simply has no Employee to show.
 *
 * Deliberately does NOT go through `requireCan`/`employees:read`. Per this
 * ticket's own framing (see its `## Comments`), seeing your own
 * name/position reflected back is not the same access pattern as
 * `listEmployees`/`getEmployee` (browsing/reading the full Employees
 * resource) — it's already implicit in who you are, authenticated. The
 * query runs on the *caller's own* client so it's still RLS-gated: the
 * additive `employees_select_own_linked` policy (migration
 * 20260915071000_employee_self_link_read.sql) permits exactly this one
 * row — `employees.id = the caller's own profiles.employee_id` — and
 * nothing else, independent of any `employees:read` grant. An Admin
 * cannot use this function to read anyone else's Employee row: the `id`
 * queried is always derived from `profile.employee_id`, never caller
 * input.
 */
export async function getOwnLinkedEmployee(
  supabase: SupabaseClient,
  profile: Pick<Profile, "employee_id">
): Promise<Pick<Employee, "id" | "name" | "position"> | null> {
  if (!profile.employee_id) {
    return null;
  }

  const { data, error } = await supabase
    .from("employees")
    .select("id, name, position")
    .eq("id", profile.employee_id)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  return data ?? null;
}

/**
 * Deletes an Employee record. Requires `employees:delete` — user story 21.
 */
export async function deleteEmployee(
  supabase: SupabaseClient,
  id: string
): Promise<void> {
  await requireCan(supabase, "delete");

  // Service-role client: see the module docstring — DELETE requires the
  // SELECT policy (`employees:read`) on top of `employees_delete`'s own
  // USING clause, which a caller granted only `employees:delete` may not
  // have. `requireCan` above already authorized this specific write.
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("employees")
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) {
    throw new Error("Employee record not found.");
  }
}
