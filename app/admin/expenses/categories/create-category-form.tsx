"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createExpenseCategoryAction, type ExpenseCategoriesActionState } from "./actions";
import { ExpenseCategoryFields } from "./category-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus } from "lucide-react";
import { toast } from "sonner";

const initialState: ExpenseCategoriesActionState = {};

export function CreateExpenseCategoryForm() {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createExpenseCategoryAction, initialState);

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
            <Plus /> เพิ่มหมวดค่าใช้จ่าย
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>เพิ่มหมวดค่าใช้จ่าย</DialogTitle>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-3">
          <ExpenseCategoryFields idPrefix="create-expense-category" />
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังเพิ่ม..." : "เพิ่มหมวดค่าใช้จ่าย"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
