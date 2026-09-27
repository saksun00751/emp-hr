"use client";

import { useActionState, useRef } from "react";
import type { Action, Resource } from "@/lib/permissions";
import { togglePresetPermissionAction, type TogglePermissionState } from "./actions";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const initialState: TogglePermissionState = {};

export function PresetPermissionCell({ presetId, resource, action, granted }: { presetId: number; resource: Resource; action: Action; granted: boolean }) {
  const [state, formAction, pending] = useActionState(togglePresetPermissionAction, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form ref={formRef} action={formAction} className="flex flex-col items-end gap-1">
      <Input type="hidden" name="presetId" value={presetId} />
      <Input type="hidden" name="resource" value={resource} />
      <Input type="hidden" name="action" value={action} />
      <Input type="hidden" name="nextGranted" value={(!granted).toString()} />
      <Switch checked={granted} disabled={pending} aria-label={`${action} ${resource}: ${granted ? "อนุญาต" : "ไม่อนุญาต"}`} onCheckedChange={() => formRef.current?.requestSubmit()} />
      {state.error && <p role="alert" className="max-w-28 text-right text-[10px] text-destructive">{state.error}</p>}
    </form>
  );
}
