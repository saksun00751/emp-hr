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
  website_content: "Website Content",
  company_settings: "Company Settings",
};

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
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Permission matrix</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Owner-exclusive: grant or revoke each Admin&apos;s Create/Read/
          Update/Delete access per resource. Toggling a cell persists
          immediately. Owners always have full access and never appear
          here.
        </p>
      </div>

      {admins.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No Admin accounts yet — create one from{" "}
          <span className="font-medium">Manage Admins</span> first.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 bg-zinc-50 px-3 py-2 text-left font-medium dark:bg-black">
                  Admin
                </th>
                {RESOURCES.map((resource) =>
                  ACTIONS.map((action) => (
                    <th
                      key={`${resource}-${action}`}
                      className="px-3 py-2 text-center font-medium"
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
                  className="border-t border-black/[.08] dark:border-white/[.1]"
                >
                  <td className="sticky left-0 whitespace-nowrap bg-zinc-50 px-3 py-2 font-medium dark:bg-black">
                    {admin.username}
                  </td>
                  {RESOURCES.map((resource) =>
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
