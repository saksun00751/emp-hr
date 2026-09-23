"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FuelType } from "@/lib/fuel/fuel-types";
import {
  deleteDepotAction,
  deleteFuelTypeAction,
  saveFuelTypeAction,
  setDepotActiveAction,
  type FuelActionState,
} from "../actions";

function useToastState(action: (prev: FuelActionState, formData: FormData) => Promise<FuelActionState>) {
  const [state, run, pending] = useActionState<FuelActionState, FormData>(action, {});
  useEffect(() => {
    if (state.notice) toast.success(state.notice);
    else if (state.error) toast.error(state.error);
  }, [state]);
  return [run, pending] as const;
}

export function DepotActiveToggle({ id, isActive }: { id: string; isActive: boolean }) {
  const [run, pending] = useToastState(setDepotActiveAction);
  return (
    <form action={run}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="isActive" value={String(!isActive)} />
      <Button size="sm" variant="outline" disabled={pending}>{isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</Button>
    </form>
  );
}

export function DepotDeleteButton({ id }: { id: string }) {
  const [run, pending] = useToastState(deleteDepotAction);
  return (
    <form action={run} onSubmit={(e) => { if (!window.confirm("ลบคลังนี้? (ลบได้เฉพาะคลังที่ยังไม่มีรายการ)")) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <Button size="sm" variant="ghost" disabled={pending}>ลบ</Button>
    </form>
  );
}

export function FuelTypeRow({ fuelType, canUpdate, canDelete }: { fuelType: FuelType; canUpdate: boolean; canDelete: boolean }) {
  const [save, saving] = useToastState(saveFuelTypeAction);
  const [remove, removing] = useToastState(deleteFuelTypeAction);
  return (
    <li className="flex flex-wrap items-center gap-2">
      <form action={save} className="flex flex-1 items-center gap-2">
        <input type="hidden" name="id" value={fuelType.id} />
        <Input name="name" defaultValue={fuelType.name} disabled={!canUpdate} className="max-w-xs" />
        <select name="isActive" defaultValue={String(fuelType.isActive)} disabled={!canUpdate} className="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="true">ใช้งาน</option>
          <option value="false">ปิดใช้งาน</option>
        </select>
        {canUpdate && <Button size="sm" variant="outline" disabled={saving}>บันทึก</Button>}
      </form>
      {canDelete && (
        <form action={remove}>
          <input type="hidden" name="id" value={fuelType.id} />
          <Button size="sm" variant="ghost" disabled={removing}>ลบ</Button>
        </form>
      )}
    </li>
  );
}

export function NewFuelTypeForm() {
  const [save, saving] = useToastState(saveFuelTypeAction);
  return (
    <form action={save} className="flex items-center gap-2">
      <Input name="name" placeholder="เช่น แก๊สโซฮอล์ 95" required className="max-w-xs" />
      <Button size="sm" disabled={saving}>เพิ่ม</Button>
    </form>
  );
}
