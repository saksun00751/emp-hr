"use client";

import { useActionState, useState } from "react";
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
import { NewPasswordForm } from "@/components/new-password-form";

const initialState: ChangeOwnPasswordFormState = {};

export function ChangePasswordForm() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline">เปลี่ยนรหัสผ่าน</Button>} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>เปลี่ยนรหัสผ่าน</DialogTitle>
          <DialogDescription>ตั้งรหัสผ่านใหม่สำหรับบัญชีของคุณ</DialogDescription>
        </DialogHeader>
        <ChangePasswordBody />
      </DialogContent>
    </Dialog>
  );
}

// Mounted with the dialog, so reopening it does not repeat the last toast.
function ChangePasswordBody() {
  const [state, action, pending] = useActionState(changeOwnPasswordAction, initialState);
  return <NewPasswordForm state={state} action={action} pending={pending} buttonClassName="self-start" />;
}
