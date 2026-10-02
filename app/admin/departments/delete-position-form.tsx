"use client";

import { useActionState, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deleteDepartmentPositionAction, type DepartmentsActionState } from "./actions";

export function DeletePositionForm({ positionId, positionName }: { positionId: string; positionName: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DepartmentsActionState, FormData>(deleteDepartmentPositionAction, {});

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!pending) setOpen(nextOpen); }}>
      <DialogTrigger render={<Button variant="outline" size="icon-sm" className="text-red-600" aria-label={`ลบตำแหน่ง ${positionName}`} />}>
        <Trash2 />
      </DialogTrigger>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>ลบตำแหน่ง “{positionName}”?</DialogTitle>
          <DialogDescription>
            ตำแหน่งนี้จะถูกลบถาวร หากมีข้อมูลพนักงานอ้างอิงอยู่ กรุณาเปลี่ยนตำแหน่งของพนักงานก่อนลบ
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="positionId" value={positionId} />
          {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button type="submit" variant="destructive" disabled={pending}>{pending ? "กำลังลบ..." : "ยืนยันลบตำแหน่ง"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
