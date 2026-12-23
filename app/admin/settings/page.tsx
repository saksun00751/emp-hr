import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { getCompanySettings, getDisabledAppMenus, PermissionDeniedError } from "@/lib/company-settings";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CompanySettingsForm } from "./company-settings-form";
import { SiteLogo } from "@/components/site-logo";
import { getSiteThemePreset } from "@/lib/site-theme";
import { AppMenusForm } from "./app-menus-form";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = {
  title: "ตั้งค่าเว็บไซต์",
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
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">ตั้งค่าเว็บไซต์</h1>
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            คุณไม่มีสิทธิ์ดูตั้งค่าเว็บไซต์ กรุณาขอให้เจ้าของระบบให้สิทธิ์การเข้าถึง
          </p>
        </div>
      );
    }
    throw err;
  }

  const grants = await getOwnGrants(supabase);
  const canUpdate = canPerform(profile, "company_settings", "update", grants);

  // null = could not load (e.g. the migration has not run); don't offer a form that would overwrite unknown state.
  const disabledMenus = await getDisabledAppMenus(supabase).catch(() => null);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">การตั้งค่า</p>
          <h1 className="text-3xl font-semibold tracking-tight">ตั้งค่าเว็บไซต์</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            จัดการชื่อเว็บไซต์ Title โลโก้ และธีมที่ใช้แสดงทั่วทั้งระบบ
          </p>
        </div>
        {canUpdate && <CompanySettingsForm settings={settings} />}
        <GuideButton guide="settings" />
      </div>

      <div className="admin-panel">
        <div className="flex items-center gap-4 border-b border-border p-5">
          <SiteLogo logoUrl={settings.logo_url} name={settings.company_name} size={64} />
          <div><p className="font-semibold">{settings.company_name}</p><p className="text-sm text-muted-foreground">ตัวอย่างโลโก้ที่แสดงในระบบ</p></div>
        </div>
        <dl className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <dt className="font-medium">ชื่อเว็บไซต์</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.company_name}
            </dd>
          </div>
          <div>
            <dt className="font-medium">Title เว็บไซต์</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">{settings.site_title}</dd>
          </div>
          <div>
            <dt className="font-medium">โลโก้</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {settings.logo_url ? "อัปโหลดแล้ว" : "ยังไม่ได้อัปโหลด"}
            </dd>
          </div>
          <div>
            <dt className="font-medium">ธีมสี</dt>
            <dd className="text-zinc-600 dark:text-zinc-400">
              {getSiteThemePreset(settings.theme_preset).name}
            </dd>
          </div>
          {!canUpdate && (
            <p className="text-zinc-500 dark:text-zinc-500">
              ดูได้อย่างเดียว — คุณไม่มีสิทธิ์แก้ไขตั้งค่าเว็บไซต์
            </p>
          )}
        </dl>
      </div>

      <AppMenusForm disabled={disabledMenus} canUpdate={canUpdate} />
    </div>
  );
}
