import type { SupabaseClient } from "@supabase/supabase-js";
import { canPerform, getOwnGrants } from "./permissions";
import { getCurrentProfile } from "./auth";
import { createServiceRoleSupabaseClient } from "./supabase/admin";

/**
 * Ticket 10: Company Settings (branding + theme config) -- the singleton,
 * site-wide resource CONTEXT.md distinguishes from Website Content ("site-
 * wide, non-page configuration: branding, theme, company info ... Distinct
 * from Website Content, which is per-page blocks").
 *
 * Follows tickets 04/05/07's now-established two-layer enforcement
 * pattern exactly:
 *
 * 1. Application code: every exported function here calls
 *    `requirePermission`, which reads the caller's own profile
 *    (`getCurrentProfile`) and their own grants (`getOwnGrants`, the
 *    ticket-05-prefactor read added specifically so 07/08/10 could each
 *    check "does *this* caller have permission on their own request"), and
 *    calls `canPerform(profile, "company_settings", action, grants)` --
 *    the exact resource name from `RESOURCES` in lib/permissions.ts, kept
 *    entirely distinct from `"website_content"`. Denies by throwing
 *    `PermissionDeniedError`.
 * 2. RLS: both functions route their `company_settings` reads/writes
 *    through the *caller's own* authenticated client (never a service-role
 *    client), so the `company_settings_select` / `company_settings_update`
 *    policies (migration 20260915065000_company_settings.sql) are a real
 *    second gate -- an Admin who somehow bypassed the application check
 *    (or called Supabase directly) is still denied at the database layer.
 *
 * Defines its own `PermissionDeniedError`, distinct from `NotOwnerError`
 * (tickets 04/05's "you are not an Owner" concept). Tickets 07
 * (lib/employees.ts) and 08 (lib/website-content.ts) built in parallel
 * and each independently defined the same-named class in their own
 * module rather than importing one shared type -- functionally fine
 * (each page only ever imports its own resource's error), but a
 * simplification candidate for a later cleanup pass rather than this
 * ticket's scope.
 */
export class PermissionDeniedError extends Error {
  constructor(action: string) {
    super(`You do not have permission to ${action} Company Settings.`);
    this.name = "PermissionDeniedError";
  }
}

export interface CompanySettings {
  id: number;
  company_name: string;
  logo_url: string | null;
  theme_primary_color: string;
  theme_secondary_color: string;
  updated_at: string;
}

const COMPANY_SETTINGS_COLUMNS =
  "id, company_name, logo_url, theme_primary_color, theme_secondary_color, updated_at";

async function requirePermission(
  supabase: SupabaseClient,
  action: "read" | "update"
) {
  const profile = await getCurrentProfile(supabase);
  const grants = profile ? await getOwnGrants(supabase) : [];

  if (!canPerform(profile, "company_settings", action, grants)) {
    throw new PermissionDeniedError(action);
  }

  return profile;
}

/**
 * Reads the singleton Company Settings row. Requires
 * `company_settings:read` (Owners always pass, per `canPerform`'s
 * short-circuit). There is exactly one row (`id = 1`, seeded by the
 * migration) -- `.single()` is safe here because the schema guarantees
 * it, not because we're assuming it.
 */
export async function getCompanySettings(
  supabase: SupabaseClient
): Promise<CompanySettings> {
  await requirePermission(supabase, "read");

  const { data, error } = await supabase
    .from("company_settings")
    .select(COMPANY_SETTINGS_COLUMNS)
    .eq("id", 1)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as CompanySettings;
}

export interface UpdateCompanySettingsInput {
  companyName?: string;
  logoUrl?: string | null;
  themePrimaryColor?: string;
  themeSecondaryColor?: string;
}

/**
 * Updates the singleton Company Settings row. Requires
 * `company_settings:update` -- deliberately a *separate* grant from
 * `read` (see the migration's comment): an Admin with only `read` can
 * view branding/theme but this call still denies them, which is what
 * lets the UI show a genuinely read-only view (no save controls) rather
 * than a save button that would just fail.
 *
 * The actual write runs on the **service-role client**, only after
 * `requirePermission` has already authorized `update` using the caller's
 * own session. This is required, not a shortcut: Postgres RLS requires
 * UPDATE's RETURNING to also satisfy the table's SELECT policy (not just
 * the UPDATE policy's own USING clause) -- confirmed empirically while
 * building ticket 07's Employee CRUD (see that ticket's `## Comments` and
 * `lib/employees.ts`'s docstring for the full reasoning). Since
 * `company_settings_select` requires `company_settings:read`
 * specifically, an Admin granted only `company_settings:update` -- the
 * very combination this function's own docstring above describes as
 * legitimate -- would otherwise have their write silently match zero
 * rows. This doesn't weaken "bypass the service layer, get blocked by
 * RLS": the RLS policies are unchanged, so a caller who issues
 * `supabase.from("company_settings").update(...)` directly with *their
 * own* client is still denied exactly as before.
 */
export async function updateCompanySettings(
  supabase: SupabaseClient,
  input: UpdateCompanySettingsInput
): Promise<CompanySettings> {
  await requirePermission(supabase, "update");

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.companyName !== undefined) update.company_name = input.companyName;
  if (input.logoUrl !== undefined) update.logo_url = input.logoUrl;
  if (input.themePrimaryColor !== undefined)
    update.theme_primary_color = input.themePrimaryColor;
  if (input.themeSecondaryColor !== undefined)
    update.theme_secondary_color = input.themeSecondaryColor;

  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("company_settings")
    .update(update)
    .eq("id", 1)
    .select(COMPANY_SETTINGS_COLUMNS)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as CompanySettings;
}
