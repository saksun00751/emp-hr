"use client";

import { useActionState } from "react";
import { createAdminAction, type AdminsActionState } from "./actions";

const initialState: AdminsActionState = {};

export function CreateAdminForm() {
  const [state, action, pending] = useActionState(
    createAdminAction,
    initialState
  );

  return (
    <form
      action={action}
      className="flex flex-col gap-3 rounded border border-black/[.15] p-4 dark:border-white/[.2]"
    >
      <h2 className="text-lg font-medium">Create Admin</h2>
      <div className="flex flex-col gap-1">
        <label htmlFor="username" className="text-sm font-medium">
          Username
        </label>
        <input
          id="username"
          name="username"
          required
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="contactEmail" className="text-sm font-medium">
          Contact Email (optional)
        </label>
        <input
          id="contactEmail"
          name="contactEmail"
          type="email"
          className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
        />
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p className="text-sm text-green-700 dark:text-green-400">
          {state.notice}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="self-start rounded-full bg-foreground px-4 py-1.5 text-sm text-background transition-colors hover:bg-[#383838] disabled:opacity-60 dark:hover:bg-[#ccc]"
      >
        {pending ? "Creating..." : "Create Admin"}
      </button>
    </form>
  );
}
