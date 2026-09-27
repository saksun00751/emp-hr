"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createDepartmentAction, type DepartmentsActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const initialState: DepartmentsActionState = {};

export function CreateDepartmentForm() {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(
    createDepartmentAction,
    initialState
  );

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
            <Plus /> เพิ่มแผนก
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เพิ่มแผนก</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="name" className="text-sm font-medium">
              ชื่อแผนก
            </Label>
            <Input
              id="name"
              name="name"
              required
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มแผนก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
