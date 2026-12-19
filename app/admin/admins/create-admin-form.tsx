"use client";

import { startTransition, useActionState, useState } from "react";
import { Plus, UserPlus } from "lucide-react";
import { createAdminAction, type AdminsActionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { PermissionPreset } from "@/lib/permissions";
import { TemporaryPassword } from "./temporary-password";

const initialState: AdminsActionState = {};

export function CreateAdminForm({ presets }: { presets: PermissionPreset[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button><Plus aria-hidden="true" /> สร้างผู้ดูแลระบบ</Button>} />
      {open && <CreateAdminDialogBody presets={presets} onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function CreateAdminDialogBody({ presets, onDone }: { presets: PermissionPreset[]; onDone: () => void }) {
  const [presetId, setPresetId] = useState("");
  const [role, setRole] = useState("admin");
  const [state, action, pending] = useActionState(createAdminAction, initialState);

  const selectedPreset = presets.find((preset) => preset.id.toString() === presetId);

  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="mb-1 flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><UserPlus className="size-5" aria-hidden="true" /></div>
          <DialogTitle>สร้างผู้ดูแลระบบ</DialogTitle>
          <DialogDescription>สร้างบัญชีผู้ดูแลระบบแยกจากข้อมูลพนักงาน ระบบจะสร้างรหัสผ่านชั่วคราวให้โดยอัตโนมัติ</DialogDescription>
        </DialogHeader>
        {state.temporaryPassword ? (
          <div className="space-y-4">
            <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{state.notice}</p>
            {state.warning && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.warning}</p>}
            <TemporaryPassword value={state.temporaryPassword} />
            <Button type="button" className="w-full" onClick={onDone}>เสร็จสิ้น</Button>
          </div>
        ) : (
                    <form
            onSubmit={(event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              startTransition(() => action(formData));
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="role">ประเภทบัญชี</Label>
              <NativeSelect id="role" name="role" value={role} onChange={(event) => setRole(event.target.value)} className="h-11 w-full">
                <NativeSelectOption value="admin">ผู้ดูแลระบบ</NativeSelectOption>
                <NativeSelectOption value="owner">เจ้าของระบบ</NativeSelectOption>
              </NativeSelect>
              {role === "owner" && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">เจ้าของระบบเข้าถึงและแก้ไขได้ทุกอย่าง รวมถึงสร้างผู้ดูแลและเจ้าของระบบคนอื่น และหน้านี้แก้ไขหรือลบบัญชีเจ้าของระบบไม่ได้</p>}
            </div>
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
              <Label htmlFor="contactPhone">เบอร์ติดต่อ <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span></Label>
              <Input id="contactPhone" name="contactPhone" type="tel" inputMode="tel" autoComplete="tel" pattern="[0-9 \-]+" placeholder="เช่น 081-234-5678" />
            </div>
            {role === "admin" && <div className="flex flex-col gap-1.5">
              <Label htmlFor="presetId">ชุดสิทธิ์</Label>
              <NativeSelect id="presetId" name="presetId" value={presetId} onChange={(event) => setPresetId(event.target.value)} required className="h-11 w-full" aria-describedby="preset-help">
                <NativeSelectOption value="" disabled>เลือกชุดสิทธิ์</NativeSelectOption>
                {presets.map((preset) => <NativeSelectOption key={preset.id} value={preset.id.toString()}>{preset.name}</NativeSelectOption>)}
                <NativeSelectOption value="none">ยังไม่กำหนดสิทธิ์ (กำหนดภายหลัง)</NativeSelectOption>
              </NativeSelect>
              <p id="preset-help" className="text-xs text-muted-foreground">
                {presetId === "none" ? "บัญชีนี้จะยังไม่มีสิทธิ์เข้าถึงข้อมูลใด ๆ" : selectedPreset?.description ?? "กำหนดว่าผู้ดูแลคนนี้เข้าถึงเมนูใดได้บ้าง"}
              </p>
            </div>}
            {state.error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{state.error}</p>}
            <div className="mt-1 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={onDone}>ยกเลิก</Button>
              <Button type="submit" disabled={pending}>{pending ? "กำลังสร้าง..." : role === "owner" ? "สร้างเจ้าของระบบ" : "สร้างผู้ดูแลระบบ"}</Button>
            </div>
          </form>
        )}
    </DialogContent>
  );
}
