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

  if (
    !Number.isFinite(input.radiusMeters) ||
    input.radiusMeters < MIN_RADIUS_METERS ||
    input.radiusMeters > MAX_RADIUS_METERS
  ) {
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
  const { data, error } = await serviceRole
    .from("worksites")
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("ไม่พบไซต์งานนี้");
  }
}
