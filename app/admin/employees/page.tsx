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
        <div className="flex flex-1 flex-col gap-4 px-5 py-7 lg:px-8 lg:py-9">
          <h1 className="text-3xl font-semibold tracking-tight">Employees</h1>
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
    <div className="flex flex-1 flex-col gap-7 px-5 py-7 lg:px-8 lg:py-9">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-6 dark:border-slate-800">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">People operations</p>
        <h1 className="text-3xl font-semibold tracking-tight">Employees</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Maintain employee details, positions and contact information.
        </p>
      </div>

      {canCreate && <CreateEmployeeForm />}

      {employees.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          No Employee records yet.
        </p>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="hidden border-b border-slate-100 bg-slate-50 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 md:grid md:grid-cols-[1.4fr_1fr_1.5fr_auto] dark:border-slate-800 dark:bg-slate-950/50"><span>Employee</span><span>Position</span><span>Contact</span><span>Actions</span></div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {employees.map((employee) => (
            <EmployeeRow
              key={employee.id}
              employee={employee}
              canUpdate={canUpdate}
              canDelete={canDelete}
            />
          ))}
          </ul>
        </div>
      )}
    </div>
  );
}
