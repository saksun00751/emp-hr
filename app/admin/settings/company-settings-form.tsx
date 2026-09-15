"use client";

import { useActionState } from "react";
import type { CompanySettings } from "@/lib/company-settings";
import {
  updateCompanySettingsAction,
  type UpdateCompanySettingsFormState,
} from "./actions";

const initialState: UpdateCompanySettingsFormState = {};

/**
 * Edit form for the Company Settings singleton, shown only when the
 * caller holds `company_settings:update` (see page.tsx) -- an Admin with
 * only `read` never renders this component at all, per the ticket's
 * "read-only view with no save controls" acceptance criterion.
 */
export function CompanySettingsForm({
  settings,
}: {
  settings: CompanySettings;
}) {
  const [state, action, pending] = useActionState(
    updateCompanySettingsAction,
    initialState
  );

  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="companyName" className="text-sm font-medium">
          Company name
        </label>
        <input
          id="companyName"
          name="companyName"
          type="text"
          required
          defaultValue={settings.company_name}
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="logoUrl" className="text-sm font-medium">
          Logo URL
        </label>
        <input
          id="logoUrl"
          name="logoUrl"
          type="text"
          defaultValue={settings.logo_url ?? ""}
          placeholder="https://…"
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="themePrimaryColor" className="text-sm font-medium">
          Theme primary color
        </label>
        <input
          id="themePrimaryColor"
          name="themePrimaryColor"
          type="text"
          required
          defaultValue={settings.theme_primary_color}
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="themeSecondaryColor" className="text-sm font-medium">
          Theme secondary color
        </label>
        <input
          id="themeSecondaryColor"
          name="themeSecondaryColor"
          type="text"
          required
          defaultValue={settings.theme_secondary_color}
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      {state.success && (
        <p className="text-sm text-green-600 dark:text-green-400">
          Saved.
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="mt-2 self-start rounded-full bg-foreground px-5 py-2 text-background transition-colors hover:bg-[#383838] disabled:opacity-60 dark:hover:bg-[#ccc]"
      >
        {pending ? "Saving..." : "Save changes"}
      </button>
    </form>
  );
}
