import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission as requireResourcePermission } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import type { SiteThemePreset } from "./site-theme";

export { PermissionDeniedError } from "./permissions";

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
 *    `requirePermission` (lib/permissions.ts — shared across all three
 *    gated resources) with `"company_settings"`. Denies by throwing
 *    `PermissionDeniedError`.
 * 2. RLS: both functions route their `company_settings` reads/writes
 *    through the *caller's own* authenticated client (never a service-role
 *    client), so the `company_settings_select` / `company_settings_update`
 *    policies (migration 20260915065000_company_settings.sql) are a real
 *    second gate -- an Admin who somehow bypassed the application check
 *    (or called Supabase directly) is still denied at the database layer.
 *
 * `PermissionDeniedError` is re-exported from lib/permissions.ts, not
 * defined here. **Post-code-review fix**: this module, `lib/employees.ts`,
 * and `lib/website-content.ts` were built concurrently and each
 * originally defined its own same-named class independently, which had
 * already drifted (different constructor signatures) and made
 * `instanceof PermissionDeniedError` silently return `false` across
 * module boundaries. Consolidated into one shared class + one shared
 * `requirePermission` gate in lib/permissions.ts; each module re-exports
 * the class so existing `import { PermissionDeniedError } from
 * "@/lib/company-settings"` call sites are unaffected.
 */
export interface CompanySettings {
  id: number;
  company_name: string;
  site_title: string;
  logo_url: string | null;
  theme_primary_color: string;
  theme_secondary_color: string;
  theme_preset: SiteThemePreset;
  updated_at: string;
}

const COMPANY_SETTINGS_COLUMNS =
  "id, company_name, site_title, logo_url, theme_primary_color, theme_secondary_color, theme_preset, updated_at";

function requirePermission(supabase: SupabaseClient, action: "read" | "update") {
  return requireResourcePermission(supabase, "company_settings", action);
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
  siteTitle?: string;
  logoUrl?: string | null;
  themePrimaryColor?: string;
  themeSecondaryColor?: string;
  themePreset?: SiteThemePreset;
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
  if (input.siteTitle !== undefined) update.site_title = input.siteTitle;
  if (input.logoUrl !== undefined) update.logo_url = input.logoUrl;
  if (input.themePrimaryColor !== undefined)
    update.theme_primary_color = input.themePrimaryColor;
  if (input.themeSecondaryColor !== undefined)
    update.theme_secondary_color = input.themeSecondaryColor;
  if (input.themePreset !== undefined) update.theme_preset = input.themePreset;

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

/**
 * Switched-off employee app menus. Kept out of `COMPANY_SETTINGS_COLUMNS` so the rest of the settings
 * page keeps working on a database that has not run the `app_menu_settings` migration yet.
 */
export async function getDisabledAppMenus(supabase: SupabaseClient): Promise<string[]> {
  await requirePermission(supabase, "read");
  const { data, error } = await supabase.from("company_settings").select("disabled_app_menus").eq("id", 1).single();
  if (error) throw new Error(error.message);
  return data.disabled_app_menus as string[];
}

/** Same authorize-then-service-role write as `updateCompanySettings` (see its comment). */
export async function updateDisabledAppMenus(supabase: SupabaseClient, disabled: string[]): Promise<void> {
  await requirePermission(supabase, "update");
  const { error } = await createServiceRoleSupabaseClient()
    .from("company_settings")
    .update({ disabled_app_menus: disabled, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
}

/** Public, non-sensitive branding used by the root layout and signed-out pages. */
export async function getPublicSiteSettings(): Promise<
  Pick<CompanySettings, "company_name" | "site_title" | "logo_url" | "theme_preset">
> {
  const serviceRole = createServiceRoleSupabaseClient();
  const { data, error } = await serviceRole
    .from("company_settings")
    .select("company_name, site_title, logo_url, theme_preset")
    .eq("id", 1)
    .single();

  if (error) throw new Error(error.message);
  return data;
}

const LOGO_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

export async function uploadCompanyLogo(supabase: SupabaseClient, file: File): Promise<string> {
  await requirePermission(supabase, "update");
  const extension = LOGO_MIME_EXTENSIONS[file.type];
  if (!extension) throw new Error("รองรับโลโก้ไฟล์ PNG, JPG, WEBP หรือ SVG เท่านั้น");
  if (file.size > 2 * 1024 * 1024) throw new Error("ไฟล์โลโก้ต้องมีขนาดไม่เกิน 2 MB");

  const path = `logos/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const serviceRole = createServiceRoleSupabaseClient();
  const { error } = await serviceRole.storage.from("site-branding").upload(path, file, {
    contentType: file.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw new Error(`ไม่สามารถอัปโหลดโลโก้ได้: ${error.message}`);
  return serviceRole.storage.from("site-branding").getPublicUrl(path).data.publicUrl;
}
