"use server";

import { revalidatePath } from "next/cache";
import { updateCompanySettings } from "@/lib/company-settings";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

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
  const logoUrl = formData.get("logoUrl")?.toString() ?? "";
  const themePrimaryColor = formData.get("themePrimaryColor")?.toString() ?? "";
  const themeSecondaryColor =
    formData.get("themeSecondaryColor")?.toString() ?? "";

  if (!companyName.trim()) {
    return { error: "Company name is required." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateCompanySettings(supabase, {
      companyName: companyName.trim(),
      logoUrl: logoUrl.trim() ? logoUrl.trim() : null,
      themePrimaryColor: themePrimaryColor.trim(),
      themeSecondaryColor: themeSecondaryColor.trim(),
    });
    revalidatePath("/admin/settings");
    return { success: true };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "Could not update Company Settings.",
    };
  }
}
