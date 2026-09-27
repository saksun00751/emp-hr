"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { createPermissionPresetAction, type TogglePermissionState } from "./actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const initialState: TogglePermissionState = {};

export function CreatePresetForm() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button><Plus /> เพิ่มชุดสิทธิ์</Button>} />
      {open && <CreatePresetDialog onClose={() => setOpen(false)} />}
    </Dialog>
  );
}

function CreatePresetDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(createPermissionPresetAction, initialState);
  useEffect(() => {
    if (state.presetId) {
      onClose();
      router.push(`/admin/permissions/presets/${state.presetId}`);
    }
  }, [onClose, router, state.presetId]);
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>เพิ่มชุดสิทธิ์</DialogTitle><DialogDescription>ชุดใหม่จะยังไม่มีสิทธิ์ จนกว่าคุณจะเปิดสิทธิ์ในแต่ละโมดูล</DialogDescription></DialogHeader>
      <form action={action} className="space-y-4">
        <div className="space-y-1.5"><Label htmlFor="preset-name">ชื่อชุดสิทธิ์</Label><Input id="preset-name" name="name" required maxLength={80} placeholder="เช่น ฝ่ายจัดซื้อ" /></div>
        <div className="space-y-1.5"><Label htmlFor="preset-description">คำอธิบาย <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span></Label><Input id="preset-description" name="description" maxLength={240} placeholder="ขอบเขตงานของผู้ใช้ชุดสิทธิ์นี้" /></div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button><Button type="submit" disabled={pending}>{pending ? "กำลังสร้าง..." : "สร้างชุดสิทธิ์"}</Button></div>
      </form>
    </DialogContent>
  );
}
