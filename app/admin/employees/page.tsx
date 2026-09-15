import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { listEmployees, PermissionDeniedError } from "@/lib/employees";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { CreateEmployeeForm } from "./create-employee-form";
import { EmployeeRow } from "./employee-row";

export const metadata = {
  title: "Employees - Emp-HR",
};

/**
 * Ticket 07: Employee CRUD, gated by the `employees` permission-matrix
 * resource (lib/permissions.ts, ticket 05) rather than a role check like
 * /admin/admins. An Owner always passes (`canPerform`'s short-circuit); an
 * Admin needs the matching grant, read via `getOwnGrants` (ticket 05's
 * prefactor — a signed-in Admin can read their own `permission_grants`
 * rows via RLS).
 *
 * `canUpdate`/`canUpdate`/`canDelete` here decide what's *rendered*
 * (create form, per-row edit/delete controls) — the real gate is
 * `lib/employees.ts` + the `employees_*` RLS policies, which this page
 * doesn't bypass: `listEmployees` itself calls `requireCan(supabase,
 * "read")` before querying, so an Admin with no `employees:read` grant at
 * all gets a caught `PermissionDeniedError` below instead of an empty list
 * (an empty list would incorrectly suggest "there are just no Employees,"
 * not "you can't see them").
 */
export default async function EmployeesPage() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);

  if (!profile) {
    redirect("/login");
  }

  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "employees", "create", grants);
  const canUpdate = canPerform(profile, "employees", "update", grants);
  const canDelete = canPerform(profile, "employees", "delete", grants);

  let employees;
  try {
    employees = await listEmployees(supabase);
  } catch (err) {
    if (err instanceof PermissionDeniedError) {
      return (
        <div className="flex flex-1 flex-col gap-4 bg-zinc-50 px-6 py-10 dark:bg-black">
          <h1 className="text-2xl font-semibold">Employees</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You don&apos;t have permission to view Employees. Ask an Owner to
            grant you <code>employees:read</code> in Permissions.
          </p>
        </div>
      );
    }
    throw err;
  }

  return (
    <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Employees</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Full CRUD is gated by the Permission Matrix — controls you don&apos;t
          have the grant for are hidden, and the underlying action is denied
          even if called directly.
        </p>
      </div>

      {canCreate && <CreateEmployeeForm />}

      {employees.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No Employee records yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {employees.map((employee) => (
            <EmployeeRow
              key={employee.id}
              employee={employee}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
