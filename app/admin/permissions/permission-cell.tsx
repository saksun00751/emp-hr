"use client";

import { useActionState, useRef } from "react";
import type { Action, Resource } from "@/lib/permissions";
import { togglePermissionAction, type TogglePermissionState } from "./actions";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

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
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col items-center gap-1">
      <Input type="hidden" name="adminId" value={adminId} />
      <Input type="hidden" name="resource" value={resource} />
      <Input type="hidden" name="action" value={action} />
      <Input type="hidden" name="nextGranted" value={(!granted).toString()} />
      <Switch
        checked={granted}
        disabled={pending}
        aria-label={`สิทธิ์ ${action} ${resource} ของผู้ดูแลระบบนี้: ${granted ? "ได้รับสิทธิ์" : "ไม่ได้รับสิทธิ์"}`}
        onCheckedChange={() => formRef.current?.requestSubmit()}
      />
      {state.error && (
        <p role="alert" className="max-w-[6rem] text-center text-[10px] text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}
