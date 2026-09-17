import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { listAdmins } from "@/lib/admins";
import {
  ACTIONS,
  RESOURCES,
  hasPermission,
  listPermissionMatrix,
} from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionCell } from "./permission-cell";

export const metadata = {
  title: "Permission matrix - Emp-HR",
};

const RESOURCE_LABELS: Record<(typeof RESOURCES)[number], string> = {
  employees: "Employees",
  website_content: "Website Content (legacy)",
  company_settings: "Company Settings",
  departments: "Departments",
};
const ACTIVE_RESOURCES = RESOURCES.filter((resource) => resource !== "website_content");

const ACTION_LABELS: Record<(typeof ACTIONS)[number], string> = {
  create: "Create",
  read: "Read",
  update: "Update",
  delete: "Delete",
};

/**
 * Ticket 05: Owner-only Permission Matrix UI. Rows are Admins (reused from
 * ticket 04's `listAdmins`), columns are every resource x action pair,
 * each cell a toggle that persists immediately (see `PermissionCell`).
 *
 * Per ADR-0003's sibling decision (CONTEXT.md's Permission Matrix
 * definition), this is Owner-exclusive: the redirect below is a UX
 * nicety only — the real gate is `lib/permissions.ts`'s `requireOwner`
 * and, at the database layer, the `permission_grants_owner_*` RLS
 * policies (see lib/permissions.ts's docstring and
 * tests/integration/permissions.test.ts).
 *
 * A freshly created Admin (ticket 04) has no rows in `permission_grants`
 * yet — `listPermissionMatrix` simply doesn't return any for them, and
 * `hasPermission` treats that absence as `false`, so every cell for that
 * Admin renders as "not granted" rather than the page erroring.
 */
export default async function PermissionsPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  if (profile.role !== "owner") {
    redirect("/admin");
  }

  const [admins, grants] = await Promise.all([
    listAdmins(supabase),
    listPermissionMatrix(supabase),
  ]);

  return (
    <div className="flex flex-1 flex-col gap-7 px-5 py-7 lg:px-8 lg:py-9">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-6 dark:border-slate-800">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">Governance</p>
        <h1 className="text-3xl font-semibold tracking-tight">Permission matrix</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Grant or revoke access for each administrator. Changes save immediately.
        </p>
      </div>

      {admins.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No Admin accounts yet — create one from{" "}
          <span className="font-medium">Manage Admins</span> first.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 bg-slate-50 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide dark:bg-slate-800">
                  Admin
                </th>
                {ACTIVE_RESOURCES.map((resource) =>
                  ACTIONS.map((action) => (
                    <th
                      key={`${resource}-${action}`}
                      className="bg-slate-50 px-3 py-3 text-center text-xs font-medium dark:bg-slate-800"
                    >
                      <div>{RESOURCE_LABELS[resource]}</div>
                      <div className="font-normal text-zinc-500 dark:text-zinc-400">
                        {ACTION_LABELS[action]}
                      </div>
                    </th>
                  ))
                )}
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr
                  key={admin.id}
                  className="border-t border-slate-100 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                >
                  <td className="sticky left-0 whitespace-nowrap bg-white px-4 py-3 font-medium dark:bg-slate-900">
                    {admin.username}
                  </td>
                  {ACTIVE_RESOURCES.map((resource) =>
                    ACTIONS.map((action) => (
                      <td
                        key={`${admin.id}-${resource}-${action}`}
                        className="px-3 py-2 text-center"
                      >
                        <PermissionCell
                          adminId={admin.id}
                          resource={resource}
                          action={action}
                          granted={hasPermission(
                            admin.id,
                            resource,
                            action,
                            grants
                          )}
                        />
                      </td>
                    ))
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
