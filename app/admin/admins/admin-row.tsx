"use client";

import { useActionState } from "react";
import type { AdminAccount } from "@/lib/admins";
import {
  deleteAdminAction,
  resetAdminPasswordAction,
  setAdminActiveAction,
  setAdminEmployeeLinkAction,
  updateAdminUsernameAction,
  type AdminsActionState,
} from "./actions";

const initialState: AdminsActionState = {};

/** One Admin's row: rename, force-reset password, deactivate/reactivate, link/unlink Employee, delete. */
export function AdminRow({ admin }: { admin: AdminAccount }) {
  const [usernameState, usernameAction, usernamePending] = useActionState(
    updateAdminUsernameAction,
    initialState
  );
  const [resetState, resetAction, resetPending] = useActionState(
    resetAdminPasswordAction,
    initialState
  );
  const [activeState, activeAction, activePending] = useActionState(
    setAdminActiveAction,
    initialState
  );
  const [linkState, linkAction, linkPending] = useActionState(
    setAdminEmployeeLinkAction,
    initialState
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteAdminAction,
    initialState
  );

  return (
    <li className="flex flex-col gap-3 rounded border border-black/[.15] p-4 dark:border-white/[.2]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{admin.username}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${
            admin.is_active
              ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"
              : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"
          }`}
        >
          {admin.is_active ? "active" : "deactivated"}
        </span>
        {admin.must_change_password && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            must change password
          </span>
        )}
      </div>

      <form action={usernameAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="adminId" value={admin.id} />
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium" htmlFor={`username-${admin.id}`}>
            Username
          </label>
          <input
            id={`username-${admin.id}`}
            name="username"
            defaultValue={admin.username}
            required
            className="rounded border border-black/[.15] px-2 py-1 text-sm dark:border-white/[.2] dark:bg-transparent"
          />
        </div>
        <button
          type="submit"
          disabled={usernamePending}
          className="rounded-full border border-black/[.15] px-3 py-1 text-sm transition-colors hover:bg-black/[.04] disabled:opacity-60 dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
        >
          {usernamePending ? "Saving..." : "Save username"}
        </button>
      </form>
      {usernameState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {usernameState.error}
        </p>
      )}
      {usernameState.notice && (
        <p className="text-sm text-green-700 dark:text-green-400">
          {usernameState.notice}
        </p>
      )}

      <form action={linkAction} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="adminId" value={admin.id} />
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium" htmlFor={`employee-${admin.id}`}>
            Employee id (optional link)
          </label>
          <input
            id={`employee-${admin.id}`}
            name="employeeId"
            defaultValue={admin.employee_id ?? ""}
            placeholder="unset"
            className="rounded border border-black/[.15] px-2 py-1 text-sm dark:border-white/[.2] dark:bg-transparent"
          />
        </div>
        <button
          type="submit"
          disabled={linkPending}
          className="rounded-full border border-black/[.15] px-3 py-1 text-sm transition-colors hover:bg-black/[.04] disabled:opacity-60 dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
        >
          {linkPending ? "Saving..." : "Save link"}
        </button>
      </form>
      {linkState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {linkState.error}
        </p>
      )}
      {linkState.notice && (
        <p className="text-sm text-green-700 dark:text-green-400">
          {linkState.notice}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <form action={resetAction}>
          <input type="hidden" name="adminId" value={admin.id} />
          <button
            type="submit"
            disabled={resetPending}
            className="rounded-full border border-black/[.15] px-3 py-1 text-sm transition-colors hover:bg-black/[.04] disabled:opacity-60 dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            {resetPending ? "Resetting..." : "Force-reset password"}
          </button>
        </form>

        <form action={activeAction}>
          <input type="hidden" name="adminId" value={admin.id} />
          <input
            type="hidden"
            name="isActive"
            value={admin.is_active ? "false" : "true"}
          />
          <button
            type="submit"
            disabled={activePending}
            className="rounded-full border border-black/[.15] px-3 py-1 text-sm transition-colors hover:bg-black/[.04] disabled:opacity-60 dark:border-white/[.2] dark:hover:bg-[#1a1a1a]"
          >
            {activePending
              ? "Saving..."
              : admin.is_active
                ? "Deactivate"
                : "Reactivate"}
          </button>
        </form>

        <form action={deleteAction}>
          <input type="hidden" name="adminId" value={admin.id} />
          <button
            type="submit"
            disabled={deletePending}
            className="rounded-full border border-red-300 px-3 py-1 text-sm text-red-700 transition-colors hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
          >
            {deletePending ? "Deleting..." : "Delete permanently"}
          </button>
        </form>
      </div>
      {resetState.notice && (
        <p className="text-sm text-green-700 dark:text-green-400">
          {resetState.notice}
        </p>
      )}
      {resetState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {resetState.error}
        </p>
      )}
      {activeState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {activeState.error}
        </p>
      )}
      {deleteState.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {deleteState.error}
        </p>
      )}
    </li>
  );
}
