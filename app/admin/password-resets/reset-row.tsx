"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RESET_STATUS_LABELS, type PasswordResetRequest } from "@/lib/password-resets";
import { completeResetAction, rejectResetAction, type ResetActionState } from "./actions";

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
const initial: ResetActionState = {};
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

function CompleteDialog({ request }: { request: PasswordResetRequest }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState(completeResetAction, initial);
  const router = useRouter();
  useEffect(() => { if (state.notice) toast.success(state.notice); else if (state.error) toast.error(state.error); }, [state.notice, state.error]);
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setPassword(randomPassword()); else if (state.temporaryPassword) router.refresh(); }}>
    <DialogTrigger render={<Button type="button" size="sm" />}>ตั้งรหัสผ่านชั่วคราว</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>ตั้งรหัสผ่านชั่วคราวให้ {request.personName || request.phone}</DialogTitle></DialogHeader>
      {state.temporaryPassword ? <div className="flex flex-col gap-3">
        <p className="text-sm">แจ้งรหัสนี้ให้พนักงานโดยตรง (ระบบแสดงครั้งเดียว) พนักงานจะต้องตั้งรหัสใหม่หลังเข้าสู่ระบบ</p>
        <p className="rounded-md border bg-muted px-3 py-2 font-mono text-lg tracking-wider select-all">{state.temporaryPassword}</p>
        <Button type="button" variant="outline" className="self-start" onClick={() => { void navigator.clipboard.writeText(state.temporaryPassword ?? ""); toast.success("คัดลอกแล้ว"); }}>คัดลอกรหัส</Button>
      </div> : <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="requestId" value={request.id} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`reset-password-${request.id}`}>รหัสผ่านชั่วคราว (อย่างน้อย 6 ตัวอักษร)</Label>
          <div className="flex gap-2">
            <Input id={`reset-password-${request.id}`} name="temporaryPassword" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={72} required className="font-mono" />
            <Button type="button" variant="outline" onClick={() => setPassword(randomPassword())}>สุ่มใหม่</Button>
          </div>
        </div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
      </form>}
    </DialogContent>
  </Dialog>;
}

function RejectDialog({ request }: { request: PasswordResetRequest }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(rejectResetAction, initial);
  useEffect(() => {
    if (state.notice) { toast.success(state.notice); queueMicrotask(() => setOpen(false)); } else if (state.error) toast.error(state.error);
  }, [state.notice, state.error]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>ปฏิเสธ</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>ปฏิเสธคำขอรีเซ็ตรหัสผ่าน #{request.requestNo}</DialogTitle></DialogHeader>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="requestId" value={request.id} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`reset-note-${request.id}`}>หมายเหตุ (ไม่บังคับ)</Label>
          <Input id={`reset-note-${request.id}`} name="note" maxLength={500} />
        </div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" variant="destructive" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ResetRow({ request, canDecide }: { request: PasswordResetRequest; canDecide: boolean }) {
  return <article className="admin-panel space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-semibold">คำขอ #{request.requestNo} · {request.personName || "ไม่พบชื่อพนักงาน"}</p>
        <p className="text-xs text-muted-foreground">โทร {request.phone} · {dateTime.format(new Date(request.createdAt))}</p>
      </div>
      <Badge variant={request.status === "pending" ? "secondary" : "outline"}>{RESET_STATUS_LABELS[request.status]}</Badge>
    </div>
    {request.note && <p className="text-sm"><span className="text-muted-foreground">ข้อความจากพนักงาน:</span> {request.note}</p>}
    {request.decisionNote && <p className="text-sm"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    {canDecide && request.status === "pending" && <div className="flex flex-wrap gap-2"><CompleteDialog request={request} /><RejectDialog request={request} /></div>}
  </article>;
}
