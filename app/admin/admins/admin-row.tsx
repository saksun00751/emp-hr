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
    <li className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-900 dark:text-slate-100">{admin.username}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${
            admin.is_active
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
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
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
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
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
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
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800"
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
            className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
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
