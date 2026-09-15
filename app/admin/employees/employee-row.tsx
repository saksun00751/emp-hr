"use client";

import { useActionState, useState } from "react";
import type { Employee } from "@/lib/employees";
import {
  deleteEmployeeAction,
  updateEmployeeAction,
  type EmployeesActionState,
} from "./actions";

const initialState: EmployeesActionState = {};

/**
 * Ticket 07: one row per Employee. `canUpdate`/`canDelete` are the current
 * caller's own grants (computed server-side in page.tsx via `canPerform`,
 * never re-derived here) — this only controls which controls are
 * *rendered*, a UX nicety. The real gate is `lib/employees.ts` +
 * `employees_update`/`_delete` RLS, which deny the underlying action
 * regardless of what this component shows, per user story 22 ("read-only
 * access is genuinely read-only, not all-or-nothing").
 */
export function EmployeeRow({
  employee,
  canUpdate,
  canDelete,
}: {
  employee: Employee;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [updateState, updateAction, updatePending] = useActionState(
    updateEmployeeAction,
    initialState
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteEmployeeAction,
    initialState
  );

  if (editing && canUpdate) {
    return (
      <li className="rounded border border-black/[.15] p-4 dark:border-white/[.2]">
        <form action={updateAction} className="flex flex-col gap-3">
          <input type="hidden" name="id" value={employee.id} />
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Name</label>
            <input
              name="name"
              defaultValue={employee.name}
              required
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Position</label>
            <input
              name="position"
              defaultValue={employee.position}
              required
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Email</label>
            <input
              name="email"
              type="email"
              defaultValue={employee.email ?? ""}
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Phone</label>
            <input
              name="phone"
              defaultValue={employee.phone ?? ""}
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Start date</label>
            <input
              name="startDate"
              type="date"
              defaultValue={employee.start_date ?? ""}
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          {updateState.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {updateState.error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={updatePending}
              className="rounded-full bg-foreground px-4 py-1.5 text-sm text-background disabled:opacity-60 dark:hover:bg-[#ccc]"
            >
              {updatePending ? "Saving..." : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-full border border-black/[.15] px-4 py-1.5 text-sm dark:border-white/[.2]"
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-2 rounded border border-black/[.15] p-4 dark:border-white/[.2]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{employee.name}</span>
        <span className="text-sm text-zinc-600 dark:text-zinc-400">
          {employee.position}
        </span>
      </div>
      <div className="text-xs text-zinc-500 dark:text-zinc-500">
        {employee.email ?? "no email"} · {employee.phone ?? "no phone"} ·{" "}
        {employee.start_date ?? "no start date"}
      </div>
      {deleteState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {deleteState.error}
        </p>
      )}
      {(canUpdate || canDelete) && (
        <div className="flex gap-2">
          {canUpdate && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-full border border-black/[.15] px-4 py-1.5 text-sm dark:border-white/[.2]"
            >
              Edit
            </button>
          )}
          {canDelete && (
            <form action={deleteAction}>
              <input type="hidden" name="id" value={employee.id} />
              <button
                type="submit"
                disabled={deletePending}
                className="rounded-full border border-red-600/[.4] px-4 py-1.5 text-sm text-red-700 disabled:opacity-60 dark:border-red-400/[.4] dark:text-red-400"
              >
                {deletePending ? "Deleting..." : "Delete"}
              </button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}
