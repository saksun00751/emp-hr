"use client";

import { useActionState, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { deleteDepartmentAction, type DepartmentsActionState } from "./actions";

export function DeleteDepartmentForm({ departmentId, departmentName }: { departmentId: string; departmentName: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DepartmentsActionState, FormData>(deleteDepartmentAction, {});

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
      <DialogTrigger render={<Button variant="outline" size="sm" className="text-red-600" />}>
        <Trash2 /> ลบแผนก
      </DialogTrigger>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>ลบแผนก “{departmentName}”?</DialogTitle>
          <DialogDescription>
            แผนกและตำแหน่งทั้งหมดภายในแผนกจะถูกลบถาวร หากมีข้อมูลพนักงานอ้างอิงอยู่ ระบบจะไม่อนุญาตให้ลบ
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="departmentId" value={departmentId} />
          {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>ยกเลิก</Button>
            <Button type="submit" variant="destructive" disabled={pending}>{pending ? "กำลังลบ..." : "ยืนยันลบแผนก"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
