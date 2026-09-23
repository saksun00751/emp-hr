import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError, requirePermission, type Action } from "@/lib/permissions";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { toFuelError } from "./errors";

export { PermissionDeniedError } from "@/lib/permissions";

/**
 * Fuel module gates (docs/superpowers/specs/2026-09-24-fuel-depot-rebuild-design.md).
 * `fuel_stock` covers depots, fuel types and receipts; `fuel_records` covers
 * issues. Reads go through the caller's client so RLS is a second gate.
 * Writes go through the `fuel_*` Postgres functions on the service-role
 * client (those functions are revoked from `authenticated`), passing the
 * caller's profile id as `p_actor` for the audit log.
 */
export type FuelResource = "fuel_stock" | "fuel_records";

/** Throws PermissionDeniedError; returns the caller's profile id. */
export async function requireFuel(
  supabase: SupabaseClient,
  resource: FuelResource,
  action: Action
): Promise<string> {
  const profile = await requirePermission(supabase, resource, action);
  if (!profile) throw new PermissionDeniedError(resource, action);
  return profile.id;
}

/** Depots and fuel types are visible to anyone who can read either resource. */
export async function requireAnyFuelRead(supabase: SupabaseClient): Promise<string> {
  try {
    return await requireFuel(supabase, "fuel_stock", "read");
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return requireFuel(supabase, "fuel_records", "read");
    }
    throw err;
  }
}

export async function callFuelRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createServiceRoleSupabaseClient().rpc(fn, args);
  if (error) throw toFuelError(error);
  return data as T;
}

export function serviceRole() {
  return createServiceRoleSupabaseClient();
}
