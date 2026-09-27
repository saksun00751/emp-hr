"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  changeOwnPasswordAction,
  type ChangeOwnPasswordFormState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: ChangeOwnPasswordFormState = {};

export function ChangePasswordForm() {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(
    changeOwnPasswordAction,
    initialState
  );

  useEffect(() => {
    // Clear the fields on success but leave the dialog open — the
    // confirmation message is the point, unlike the create/edit modals
    // elsewhere, which auto-close because there's nothing left to show.
    if (state.notice) {
      formRef.current?.reset();
    }
  }, [state.notice]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline">เปลี่ยนรหัสผ่าน</Button>} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เปลี่ยนรหัสผ่าน</DialogTitle>
          <DialogDescription>ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ</DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={action} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="password" className="text-sm font-medium">
              รหัสผ่านใหม่
            </Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="confirmPassword" className="text-sm font-medium">
              ยืนยันรหัสผ่านใหม่
            </Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              className="rounded border border-black/[.15] px-3 py-2 dark:border-white/[.2] dark:bg-transparent"
            />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          {state.notice && (
            <p className="text-sm text-green-700 dark:text-green-400">
              {state.notice}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "ตั้งรหัสผ่านใหม่"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
