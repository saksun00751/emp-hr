"use server";

import { revalidatePath } from "next/cache";
import { updateCompanySettings, updateDisabledAppMenus, uploadCompanyLogo } from "@/lib/company-settings";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { isSiteThemePreset } from "@/lib/site-theme";
import { disabledFrom } from "@/lib/app-menus";

/**
 * Ticket 10: the single Server Action behind the /admin/settings edit
 * form -- a thin wrapper around `lib/company-settings.ts#updateCompanySettings`,
 * no business logic here, per the spec's "UI contains no business logic"
 * testing decision. `updateCompanySettings` re-checks
 * `company_settings:update` itself (and RLS backs that up at the database
 * layer), so an Admin who somehow reached this form, or an Admin with only
 * `read` who forged a submission, still gets denied with
 * `PermissionDeniedError`'s message surfaced as form state.
 */

export interface UpdateCompanySettingsFormState {
  error?: string;
  success?: boolean;
}

export async function updateCompanySettingsAction(
  _prevState: UpdateCompanySettingsFormState,
  formData: FormData
): Promise<UpdateCompanySettingsFormState> {
  const companyName = formData.get("companyName")?.toString() ?? "";
  const siteTitle = formData.get("siteTitle")?.toString() ?? "";
  const logo = formData.get("logo");
  const themePreset = formData.get("themePreset")?.toString() ?? "";

  if (!companyName.trim()) {
    return { error: "กรุณากรอกชื่อเว็บไซต์" };
  }
  if (!siteTitle.trim()) {
    return { error: "กรุณากรอก Title เว็บไซต์" };
  }
  if (!isSiteThemePreset(themePreset)) return { error: "กรุณาเลือกธีม" };

  const supabase = await createServerActionSupabaseClient();

  try {
    const logoUrl = logo instanceof File && logo.size > 0
      ? await uploadCompanyLogo(supabase, logo)
      : undefined;
    await updateCompanySettings(supabase, {
      companyName: companyName.trim(),
      siteTitle: siteTitle.trim(),
      logoUrl,
      themePreset,
    });
    revalidatePath("/admin/settings");
    revalidatePath("/", "layout");
    return { success: true };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "ไม่สามารถอัปเดตตั้งค่าเว็บไซต์ได้",
    };
  }
}

export async function updateAppMenusAction(
  _prevState: UpdateCompanySettingsFormState,
  formData: FormData
): Promise<UpdateCompanySettingsFormState> {
  const supabase = await createServerActionSupabaseClient();
  try {
    await updateDisabledAppMenus(supabase, disabledFrom(formData.getAll("enabled").map(String)));
    revalidatePath("/admin/settings");
    return { success: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "ไม่สามารถบันทึกเมนูแอปได้" };
  }
}
