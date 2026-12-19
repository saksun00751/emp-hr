"use client";

import { useActionState, useEffect, useState } from "react";
import {
  updateOwnProfileAction,
  type UpdateOwnProfileFormState,
} from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: UpdateOwnProfileFormState = {};

export function EditProfileForm({
  username,
  displayName,
  contactPhone,
}: {
  username: string;
  displayName: string;
  contactPhone: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    updateOwnProfileAction,
    initialState
  );

  useEffect(() => {
    if (state.notice) {
      queueMicrotask(() => setOpen(false));
    }
  }, [state.notice]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Pencil /> แก้ไขข้อมูล
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>แก้ไขข้อมูลของฉัน</DialogTitle>
          <DialogDescription>
            เปลี่ยนชื่อผู้ใช้จะเปลี่ยนชื่อที่ใช้เข้าสู่ระบบครั้งถัดไปด้วย
          </DialogDescription>
        </DialogHeader>
        <form key={`${displayName}|${username}|${contactPhone}`} action={action} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="displayName" className="text-sm font-medium">ชื่อที่ใช้แสดง</Label>
            <Input id="displayName" name="displayName" defaultValue={displayName} required maxLength={100} autoComplete="name" />
            <p className="text-xs text-muted-foreground">ใช้แสดงในระบบและไม่กระทบชื่อที่ใช้เข้าสู่ระบบ</p>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="username" className="text-sm font-medium">
              ชื่อผู้ใช้
            </Label>
            <Input
              id="username"
              name="username"
              defaultValue={username}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="contactPhone" className="text-sm font-medium">
              เบอร์ติดต่อ (ไม่บังคับ)
            </Label>
            <Input
              id="contactPhone"
              name="contactPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              pattern="[0-9 \-]+"
              defaultValue={contactPhone ?? ""}
            />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
