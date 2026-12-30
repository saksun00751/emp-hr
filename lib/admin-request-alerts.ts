import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./auth";
import { canPerform, getOwnGrants, type PermissionGrant } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { REQUEST_TYPES, type PendingRequestGroup, type RequestType } from "./admin-request-types";

const LATEST_LIMIT = 5;

/** Mirrors each table's select policy (password resets also need the menu's `employees` read). */
function canSee(profile: Profile, type: RequestType, grants: PermissionGrant[]): boolean {
  switch (type) {
    case "leave": return canPerform(profile, "leave", "read", grants);
    case "repair": return canPerform(profile, "repairs", "read", grants);
    case "expense": return canPerform(profile, "expenses", "read", grants);
    case "supply": return canPerform(profile, "supplies", "read", grants);
    case "correction": return canPerform(profile, "attendance_corrections", "read", grants);
    case "password_reset":
      return canPerform(profile, "employees", "read", grants) && canPerform(profile, "employees", "update", grants);
  }
}

/**
 * Pending requests the signed-in Admin may see. `supabase` must be that Admin's own client so RLS applies; only the
 * employee names are read with the service role, and only for rows RLS already returned.
 */
export async function loadPendingRequests(supabase: SupabaseClient, profile: Profile): Promise<PendingRequestGroup[]> {
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const results = await Promise.all(
    REQUEST_TYPES.filter(({ type }) => canSee(profile, type, grants)).map(async ({ type, table }) => {
      const { data, count, error } = await supabase
        .from(table)
        .select("id, person_id, created_at", { count: "exact" })
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(LATEST_LIMIT);
      if (error) console.error(`request alerts: ${table}: ${error.message}`);
      return { type, count: error ? null : (count ?? 0), rows: (data ?? []) as { id: string; person_id: string; created_at: string }[] };
    }),
  );

  const personIds = [...new Set(results.flatMap((result) => result.rows.map((row) => row.person_id)))];
  const names = new Map<string, string>();
  if (personIds.length) {
    const { data, error } = await createServiceRoleSupabaseClient().from("people").select("id, first_name, last_name").in("id", personIds);
    if (error) console.error(`request alerts: people: ${error.message}`);
    for (const person of data ?? []) names.set(person.id, `${person.first_name} ${person.last_name}`.trim());
  }

  return results.map(({ type, count, rows }) => ({
    type,
    count,
    latest: rows.map((row) => ({ id: row.id, personName: names.get(row.person_id) || "พนักงาน", createdAt: row.created_at })),
  }));
}
