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
      <li className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <form action={updateAction} className="flex flex-col gap-3">
          <input type="hidden" name="id" value={employee.id} />
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium">Name</label>
            <input
              name="name"
              defaultValue={employee.name}
              required
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950"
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
    <li className="group grid gap-4 px-5 py-4 transition hover:bg-slate-50 md:grid-cols-[1.4fr_1fr_1.5fr_auto] md:items-center dark:hover:bg-slate-800/50">
      <div className="flex flex-wrap items-baseline justify-between gap-2 md:block">
        <span className="font-medium text-slate-800 dark:text-slate-100">{employee.name}</span>
        <span className="text-sm text-slate-500 md:block md:mt-1">
          {employee.position}
        </span>
      </div>
      <div className="text-xs text-slate-500">
        {employee.email ?? "no email"} · {employee.phone ?? "no phone"} ·{" "}
        {employee.start_date ?? "no start date"}
      </div>
      {deleteState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {deleteState.error}
        </p>
      )}
      {(canUpdate || canDelete) && (
        <div className="flex gap-2 md:justify-end">
          {canUpdate && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-white dark:border-slate-700 dark:hover:bg-slate-900"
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
                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 disabled:opacity-60 dark:border-red-900/50 dark:text-red-400"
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
