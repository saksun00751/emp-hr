"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createLeaveTypeAction, type LeaveTypesActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_BALANCE_DAYS } from "@/lib/leave-types";
import { toast } from "sonner";

const initialState: LeaveTypesActionState = {};

export function CreateLeaveTypeForm({ employeeCount, canGrant }: { employeeCount: number; canGrant: boolean }) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createLeaveTypeAction, initialState);

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus /> เพิ่มประเภทการลา
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>เพิ่มประเภทการลา</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="leave-type-name">ชื่อประเภทการลา</Label>
            <Input id="leave-type-name" name="name" placeholder="เช่น ลาพักร้อน" maxLength={100} required />
          </div>
          {canGrant && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="leave-type-days">โควตาเริ่มต้น (วัน) — ไม่บังคับ</Label>
              <Input id="leave-type-days" name="defaultDays" type="number" min={0} max={MAX_BALANCE_DAYS} step={0.5} placeholder="เช่น 6" />
              <p className="text-xs text-muted-foreground">
                ถ้ากรอก จะให้โควตานี้แก่พนักงานที่ทำงานอยู่ทั้งหมด {employeeCount} คนทันที (แก้รายคนได้ภายหลัง)
              </p>
            </div>
          )}
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มประเภทการลา"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
