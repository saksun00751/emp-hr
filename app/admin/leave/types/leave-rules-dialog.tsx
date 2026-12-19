"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { AdminLeaveType } from "@/lib/leave-types";
import { saveLeaveTypeRulesAction, type LeaveTypesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: LeaveTypesActionState = {};

export function LeaveRulesDialog({ leaveType }: { leaveType: AdminLeaveType }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveLeaveTypeRulesAction, initialState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>ตั้งสิทธิ์</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>สิทธิ์ {leaveType.name}</DialogTitle>
          <DialogDescription>จำนวนวันต่อปีตามอายุงาน ครบอายุงานระหว่างปีได้สิทธิ์ขั้นใหม่ทันที</DialogDescription>
        </DialogHeader>
        {/* The content unmounts on close, so each opening starts from the saved rules. */}
        <RulesForm
          key={JSON.stringify([leaveType.tiers, leaveType.carryOverMaxDays])}
          leaveType={leaveType}
          action={action}
          pending={pending}
          error={state.error}
        />
      </DialogContent>
    </Dialog>
  );
}

function RulesForm({
  leaveType,
  action,
  pending,
  error,
}: {
  leaveType: AdminLeaveType;
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
}) {
  const nextKey = useRef(leaveType.tiers.length);
  const [rows, setRows] = useState(() =>
    leaveType.tiers.map((tier, key) => ({ key, minYears: String(tier.minYears), days: String(tier.days) }))
  );

  function change(key: number, field: "minYears" | "days", value: string) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  }

  return (
    <form
      onSubmit={(event) => {
        // Submitted by hand so React does not reset the fields when saving fails.
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(() => action(formData));
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="leaveTypeId" value={leaveType.id} />
      {rows.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีขั้นสิทธิ์ พนักงานจะได้ 0 วัน</p>}
      {rows.map((row) => (
        <div key={row.key} className="flex items-end gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
            อายุงานครบ (ปี)
            <Input name="minYears" type="number" min={0} step={1} required value={row.minYears} onChange={(e) => change(row.key, "minYears", e.target.value)} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs font-medium">
            ได้ปีละ (วัน)
            <Input name="days" type="number" min={0} max={366} step={0.5} required value={row.days} onChange={(e) => change(row.key, "days", e.target.value)} />
          </label>
          <Button type="button" variant="ghost" size="icon" aria-label="ลบขั้นนี้" onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          const key = nextKey.current++;
          setRows((current) => [...current, { key, minYears: "", days: "" }]);
        }}
      >
        <Plus /> เพิ่มขั้น
      </Button>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`carry-${leaveType.id}`}>ยกยอดไปปีถัดไปได้ไม่เกิน (วัน)</Label>
        <Input id={`carry-${leaveType.id}`} name="carryOverMaxDays" type="number" min={0} max={366} step={0.5} required defaultValue={leaveType.carryOverMaxDays} />
        <p className="text-xs text-muted-foreground">0 = ไม่ยกยอด</p>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
    </form>
  );
}
