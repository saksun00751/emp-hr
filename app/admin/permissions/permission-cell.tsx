"use client";

import { useActionState } from "react";
import type { Action, Resource } from "@/lib/permissions";
import { togglePermissionAction, type TogglePermissionState } from "./actions";

const initialState: TogglePermissionState = {};

/**
 * One matrix cell: a toggle button for a single (admin, resource, action)
 * grant. Persists immediately on click (no separate "save" step), per the
 * ticket's acceptance criterion. `granted` reflects server state — after
 * the action revalidates `/admin/permissions`, this component re-renders
 * with the fresh value from the reloaded page.
 */
export function PermissionCell({
  adminId,
  resource,
  action,
  granted,
}: {
  adminId: string;
  resource: Resource;
  action: Action;
  granted: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    togglePermissionAction,
    initialState
  );

  return (
    <form action={formAction} className="flex flex-col items-center gap-1">
      <input type="hidden" name="adminId" value={adminId} />
      <input type="hidden" name="resource" value={resource} />
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="nextGranted" value={(!granted).toString()} />
      <button
        type="submit"
        disabled={pending}
        aria-pressed={granted}
        aria-label={`${resource} ${action} for this admin: ${granted ? "granted" : "not granted"}`}
        className={`h-6 w-11 rounded-full border transition-colors disabled:opacity-60 ${
          granted
            ? "border-green-600 bg-green-500"
            : "border-black/[.2] bg-zinc-200 dark:border-white/[.2] dark:bg-zinc-700"
        }`}
      >
        <span
          className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            granted ? "translate-x-5" : "translate-x-1"
          }`}
        />
      </button>
      {state.error && (
        <p role="alert" className="max-w-[6rem] text-center text-[10px] text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
