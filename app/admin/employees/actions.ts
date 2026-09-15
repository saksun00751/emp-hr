"use server";

import { revalidatePath } from "next/cache";
import {
  createEmployee,
  deleteEmployee,
  updateEmployee,
} from "@/lib/employees";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Ticket 07: Server Actions behind the /admin/employees UI. Thin wrappers
 * around `lib/employees.ts` — no business logic here, per the spec's "UI
 * contains no business logic" testing decision. Every function in
 * lib/employees.ts re-checks the permission matrix itself (and RLS backs
 * that up at the database layer), so a caller without the grant is denied
 * regardless of what this layer does — it exists only to surface a
 * readable message, same precedent as ticket 04's app/admin/admins/actions.ts.
 */

export interface EmployeesActionState {
  error?: string;
  notice?: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export async function createEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const name = formData.get("name")?.toString().trim() ?? "";
  const position = formData.get("position")?.toString().trim() ?? "";
  const email = formData.get("email")?.toString().trim() || null;
  const phone = formData.get("phone")?.toString().trim() || null;
  const startDate = formData.get("startDate")?.toString().trim() || null;

  if (!name || !position) {
    return { error: "Name and position are required." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    const employee = await createEmployee(supabase, {
      name,
      position,
      email,
      phone,
      startDate,
    });
    revalidatePath("/admin/employees");
    return { notice: `Created "${employee.name}".` };
  } catch (err) {
    return { error: errorMessage(err, "Could not create the Employee.") };
  }
}

export async function updateEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const id = formData.get("id")?.toString() ?? "";
  const name = formData.get("name")?.toString().trim() ?? "";
  const position = formData.get("position")?.toString().trim() ?? "";
  const email = formData.get("email")?.toString().trim() || null;
  const phone = formData.get("phone")?.toString().trim() || null;
  const startDate = formData.get("startDate")?.toString().trim() || null;

  if (!id || !name || !position) {
    return { error: "Name and position are required." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateEmployee(supabase, id, { name, position, email, phone, startDate });
    revalidatePath("/admin/employees");
    return { notice: "Updated." };
  } catch (err) {
    return { error: errorMessage(err, "Could not update the Employee.") };
  }
}

export async function deleteEmployeeAction(
  _prevState: EmployeesActionState,
  formData: FormData
): Promise<EmployeesActionState> {
  const id = formData.get("id")?.toString() ?? "";

  if (!id) {
    return { error: "Missing Employee id." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await deleteEmployee(supabase, id);
    revalidatePath("/admin/employees");
    return { notice: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err, "Could not delete the Employee.") };
  }
}
