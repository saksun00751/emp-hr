"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Check, Pencil, Plus, X } from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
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

export function FuelTypeCard({
  fuelType,
  depotCount,
  canUpdate,
  canDelete,
}: {
  fuelType: FuelType;
  depotCount: number;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [save, saving] = useToastState(saveFuelTypeAction);
  const [remove, removing] = useToastState(deleteFuelTypeAction);
  const [editing, setEditing] = useState(false);

  return (
    <li className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4", !fuelType.isActive && "bg-muted/40")}>
      {editing ? (
        <form
          action={(formData) => {
            save(formData);
            setEditing(false);
          }}
          className="flex items-center gap-2"
        >
          <input type="hidden" name="id" value={fuelType.id} />
          <input type="hidden" name="isActive" value={String(fuelType.isActive)} />
          <Input key={fuelType.name} name="name" defaultValue={fuelType.name} required autoFocus />
          <Button size="icon" aria-label="บันทึกชื่อ" disabled={saving}><Check /></Button>
          <Button type="button" size="icon" variant="ghost" aria-label="ยกเลิก" onClick={() => setEditing(false)}><X /></Button>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{fuelType.name}</p>
            <p className="text-xs text-muted-foreground">{depotCount > 0 ? `ใช้ใน ${depotCount} คลัง` : "ยังไม่มีคลังใช้"}</p>
          </div>
          {fuelType.isActive ? <Badge variant="secondary">ใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}
        </div>
      )}
      {canUpdate && !editing && (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil /> แก้ชื่อ</Button>
          <form action={save}>
            <input type="hidden" name="id" value={fuelType.id} />
            <input type="hidden" name="name" value={fuelType.name} />
            <input type="hidden" name="isActive" value={String(!fuelType.isActive)} />
            <Button size="sm" variant="outline" disabled={saving}>{fuelType.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</Button>
          </form>
          {canDelete && depotCount === 0 && (
            <form action={remove} onSubmit={(e) => { if (!window.confirm(`ลบชนิดน้ำมัน ${fuelType.name}?`)) e.preventDefault(); }}>
              <input type="hidden" name="id" value={fuelType.id} />
              <Button size="sm" variant="ghost" disabled={removing}>ลบ</Button>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

export function NewFuelTypeCard() {
  const [save, saving] = useToastState(saveFuelTypeAction);
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <li className="flex flex-col justify-center gap-2 rounded-lg border border-dashed bg-card p-4">
      <p className="text-sm font-medium">เพิ่มชนิดน้ำมัน</p>
      <form
        ref={formRef}
        action={(formData) => {
          save(formData);
          formRef.current?.reset();
        }}
        className="flex items-center gap-2"
      >
        <Input name="name" placeholder="เช่น แก๊สโซฮอล์ 95" required />
        <Button size="icon" variant="outline" aria-label="เพิ่ม" disabled={saving}><Plus /></Button>
      </form>
    </li>
  );
}
