"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import type { PermissionPreset } from "@/lib/permissions";
import { assignPermissionPresetAction, type TogglePermissionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

const initialState: TogglePermissionState = {};

export function AssignPresetForm({ adminId, currentPresetId, presets }: { adminId: string; currentPresetId: number | null; presets: PermissionPreset[] }) {
  const [state, action, pending] = useActionState(assignPermissionPresetAction, initialState);
  useEffect(() => {
    if (state.notice) toast.success(state.notice);
    if (state.error) toast.error(state.error);
  }, [state]);
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row">
      <Input type="hidden" name="adminId" value={adminId} />
      <NativeSelect name="presetId" defaultValue={currentPresetId?.toString() ?? ""} required className="h-11 flex-1">
        <NativeSelectOption value="" disabled>เลือกชุดสิทธิ์</NativeSelectOption>
        {presets.map((preset) => <NativeSelectOption key={preset.id} value={preset.id.toString()}>{preset.name}</NativeSelectOption>)}
      </NativeSelect>
      <Button type="submit" disabled={pending}>{pending ? "กำลังบันทึก..." : "ใช้ชุดสิทธิ์นี้"}</Button>
    </form>
  );
}
