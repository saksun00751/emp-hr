"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createDepartmentPositionAction, type DepartmentsActionState } from "./actions";
import { toast } from "sonner";

export function CreatePositionForm({ departmentId, departmentName }: { departmentId: string; departmentName: string }) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createDepartmentPositionAction, {} as DepartmentsActionState);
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
      <DialogTrigger render={<Button type="button" size="sm" variant="outline"><Plus /> เพิ่มตำแหน่ง</Button>} />
      <DialogContent>
        <DialogHeader><DialogTitle>เพิ่มตำแหน่งในแผนก {departmentName}</DialogTitle></DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <Input type="hidden" name="departmentId" value={departmentId} />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`position-${departmentId}`}>ชื่อตำแหน่ง</Label>
            <Input id={`position-${departmentId}`} name="name" required />
          </div>
          {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังเพิ่ม..." : "เพิ่มตำแหน่ง"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
