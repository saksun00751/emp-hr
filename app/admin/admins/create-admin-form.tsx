"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Plus, UserPlus } from "lucide-react";
import { createAdminAction, type AdminsActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TemporaryPassword } from "./temporary-password";

const initialState: AdminsActionState = {};

export function CreateAdminForm() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button><Plus aria-hidden="true" /> สร้างผู้ดูแลระบบ</Button>} />
      {open && <CreateAdminDialogBody onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function CreateAdminDialogBody({ onDone }: { onDone: () => void }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(createAdminAction, initialState);

  useEffect(() => {
    if (state.temporaryPassword) formRef.current?.reset();
  }, [state.temporaryPassword]);

  return (
    <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="mb-1 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><UserPlus className="size-5" aria-hidden="true" /></div>
          <DialogTitle>สร้างผู้ดูแลระบบ</DialogTitle>
          <DialogDescription>สร้างบัญชีผู้ดูแลระบบแยกจากข้อมูลพนักงาน ระบบจะสร้างรหัสผ่านชั่วคราวให้โดยอัตโนมัติ</DialogDescription>
        </DialogHeader>
        {state.temporaryPassword ? (
          <div className="space-y-4">
            <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{state.notice}</p>
            <TemporaryPassword value={state.temporaryPassword} />
            <Button type="button" className="w-full" onClick={onDone}>เสร็จสิ้น</Button>
          </div>
        ) : (
          <form ref={formRef} action={action} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="displayName">ชื่อที่ใช้แสดง</Label>
              <Input id="displayName" name="displayName" required maxLength={100} autoComplete="name" placeholder="เช่น สมชาย ใจดี" />
              <p className="text-xs text-muted-foreground">ชื่อที่แสดงในระบบ แก้ไขภายหลังได้และไม่กระทบการเข้าสู่ระบบ</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="username">ชื่อผู้ใช้</Label>
              <Input id="username" name="username" required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_-]+" autoComplete="off" placeholder="เช่น admin-finance" aria-describedby="username-help" />
              <p id="username-help" className="text-xs text-muted-foreground">อังกฤษ ตัวเลข ขีดล่าง หรือขีดกลาง ความยาว 3–30 ตัวอักษร</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="contactEmail">อีเมลติดต่อ <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span></Label>
              <Input id="contactEmail" name="contactEmail" type="email" autoComplete="email" placeholder="name@company.com" />
            </div>
            {state.error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.error}</p>}
            <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={onDone}>ยกเลิก</Button>
              <Button type="submit" disabled={pending}>{pending ? "กำลังสร้าง..." : "สร้างผู้ดูแลระบบ"}</Button>
            </div>
          </form>
        )}
    </DialogContent>
  );
}
