import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getCompanySettings, PermissionDeniedError } from "@/lib/company-settings";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CompanySettingsForm } from "./company-settings-form";

export const metadata = {
  title: "Company Settings - Emp-HR",
};

/**
 * Ticket 10: Company Settings (branding + theme config) UI. Distinct
 * resource from Website Content (CONTEXT.md) -- an Admin granted
 * `website_content` permissions but not `company_settings` permissions
 * gets exactly the same denial here as an Admin with no grants at all,
 * since this page only ever checks the `company_settings` resource (see
 * tests/integration/company-settings.test.ts's resource-independence
 * case).
 *
 * Three states, per the ticket's acceptance criteria:
 * 1. Owner, or an Admin granted `company_settings:read` (or `update`,
 *    which implies viewing): sees current settings.
 * 2. Additionally granted `company_settings:update`: sees the edit form
 *    with save controls.
 * 3. Neither grant: a clear "denied" message, not a crash -- caught from
 *    `getCompanySettings`'s `PermissionDeniedError` rather than checked
 *    ad hoc here, so the page's denial path exercises the exact same
 *    service-layer gate the acceptance criteria and tests care about.
 */
export default async function CompanySettingsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  let settings;
  try {
    settings = await getCompanySettings(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 bg-zinc-50 px-6 py-10 dark:bg-black">
          <h1 className="text-2xl font-semibold">Company Settings</h1>
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            You do not have permission to view Company Settings. Ask an
            Owner to grant you access.
          </p>
        </div>
      );
    }
    throw err;
  }

  const grants = await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "company_settings", "update", grants);

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Company Settings</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Site-wide branding and theme configuration, distinct from
          Website Content&apos;s per-page blocks.
        </p>
      </div>

      {canUpdate ? (
        <CompanySettingsForm settings={settings} />
      ) : (
        <dl className="flex w-full max-w-sm flex-col gap-3 text-sm">
          <div>
            <dt className="font-medium">Company name</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.company_name}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Logo URL</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.logo_url ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Theme primary color</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.theme_primary_color}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Theme secondary color</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.theme_secondary_color}
            </dd>
          </div>
          <p className="text-zinc-500 dark:text-zinc-500">
            Read-only — you don&apos;t have permission to edit Company
            Settings.
          </p>
        </dl>
      )}
    </div>
  );
}
