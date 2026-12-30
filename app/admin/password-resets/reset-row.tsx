"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Briefcase, Building2, KeyRound, MessageSquareText, Phone, TriangleAlert, UserSearch, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { refreshRequestCounts } from "@/components/admin-request-alerts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RESET_STATUS_LABELS, type PasswordResetRequest } from "@/lib/password-resets";
import { APPROVE_BUTTON, CONFIRM_REJECT_BUTTON, Fact, REJECT_BUTTON, STATUS_DONE, STATUS_PENDING, STATUS_REJECTED } from "../_components/request-ui";
import { cn } from "@/lib/utils";
import { completeResetAction, lookupRequesterAction, rejectResetAction, type LookupResult, type ResetActionState } from "./actions";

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
  useEffect(() => { if (state.notice) { toast.success(state.notice); refreshRequestCounts(); } else if (state.error) toast.error(state.error); }, [state.notice, state.error]);
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setPassword(randomPassword()); else if (state.temporaryPassword) router.refresh(); }}>
    <DialogTrigger render={<Button type="button" className={APPROVE_BUTTON} />}><KeyRound aria-hidden />ตั้งรหัสผ่านชั่วคราว</DialogTrigger>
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
        <Button type="submit" disabled={pending} className={cn(APPROVE_BUTTON, "self-start")}>{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
      </form>}
    </DialogContent>
  </Dialog>;
}

const dateOnly = new Intl.DateTimeFormat("th-TH", { dateStyle: "long", timeZone: "Asia/Bangkok" });

/** "ดูข้อมูลผู้ขอ": looks the employee up by the request's phone only when opened, so the list never carries personal data. */
function RequesterDialog({ request }: { request: PasswordResetRequest }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [pending, startTransition] = useTransition();
  const load = () => startTransition(async () => setResult(await lookupRequesterAction(request.id)));
  const lookup = result?.lookup;
  const profile = lookup?.profile;
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setResult(null); load(); } }}>
    <DialogTrigger render={<Button type="button" variant="outline" className="h-10 gap-2 [&_svg]:size-4 px-4 md:h-9" />}><UserSearch aria-hidden />ดูข้อมูลผู้ขอ</DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>ข้อมูลผู้ขอ · คำขอ #{request.requestNo}</DialogTitle>
        <DialogDescription>ค้นหาจากเบอร์โทร {request.phone} ใช้ยืนยันตัวตนก่อนแจ้งรหัสผ่านชั่วคราว</DialogDescription>
      </DialogHeader>
      {pending && !result && <p className="text-sm text-muted-foreground" aria-live="polite">กำลังค้นหาข้อมูลพนักงาน…</p>}
      {result?.error && <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-sm text-destructive">{result.error}</p>
        <Button type="button" variant="outline" onClick={() => { setResult(null); load(); }}>ลองอีกครั้ง</Button>
      </div>}
      {lookup && !profile && <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />ไม่พบพนักงานที่ใช้เบอร์ {lookup.phone} (อาจถูกเปลี่ยนเบอร์หรือลบข้อมูลไปแล้ว) ควรไม่ตั้งรหัสผ่านจนกว่าจะตรวจสอบตัวตน
      </p>}
      {lookup && profile && <div className="flex flex-col gap-4">
        {!lookup.matchesRequest && <p role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />เบอร์นี้ตอนนี้เป็นของพนักงานคนละคนกับที่ระบบผูกคำขอไว้ตอนส่ง ควรตรวจสอบก่อนตั้งรหัสผ่าน
        </p>}
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><UserRound className="size-6" aria-hidden /></span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{profile.name}{profile.nickname ? ` (${profile.nickname})` : ""}</p>
            <p className="text-sm text-muted-foreground">รหัสพนักงาน {profile.employeeCode} · {profile.statusLabel}</p>
          </div>
        </div>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact icon={Briefcase} label="ตำแหน่ง">{profile.position || "—"}</Fact>
          <Fact icon={Building2} label="แผนก">{profile.departmentName ?? "—"}</Fact>
          <Fact icon={Phone} label="เบอร์โทรในระบบ">{profile.phone ?? "—"}</Fact>
          <Fact icon={KeyRound} label="ชื่อผู้ใช้แอป">{profile.appUsername ?? "—"}</Fact>
          {profile.startDate && <Fact icon={Briefcase} label="วันที่เริ่มงาน">{dateOnly.format(new Date(`${profile.startDate}T12:00:00+07:00`))}</Fact>}
          {profile.email && <Fact icon={MessageSquareText} label="อีเมล">{profile.email}</Fact>}
          {profile.emergencyContactName && <div className="rounded-xl bg-muted/50 px-3.5 py-3 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">ผู้ติดต่อฉุกเฉิน</dt>
            <dd className="mt-1 text-sm">{profile.emergencyContactName}{profile.emergencyContactRelationship ? ` (${profile.emergencyContactRelationship})` : ""}{profile.emergencyContactPhone ? ` · ${profile.emergencyContactPhone}` : ""}</dd>
          </div>}
        </dl>
        {profile.status === "terminated" && <p className="text-sm text-destructive">พนักงานคนนี้สิ้นสุดการจ้างแล้ว</p>}
      </div>}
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
    <DialogTrigger render={<Button type="button" variant="outline" className={REJECT_BUTTON} />}><X aria-hidden />ปฏิเสธ</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>ปฏิเสธคำขอรีเซ็ตรหัสผ่าน #{request.requestNo}</DialogTitle></DialogHeader>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="requestId" value={request.id} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`reset-note-${request.id}`}>หมายเหตุ (ไม่บังคับ)</Label>
          <Input id={`reset-note-${request.id}`} name="note" maxLength={500} />
        </div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" disabled={pending} className={CONFIRM_REJECT_BUTTON}>{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

const STATUS_STYLES: Record<PasswordResetRequest["status"], string> = { pending: STATUS_PENDING, completed: STATUS_DONE, rejected: STATUS_REJECTED };

export function ResetRow({ request, canDecide }: { request: PasswordResetRequest; canDecide: boolean }) {
  return <article className="admin-panel flex flex-col">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/30 px-5 py-4">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">คำขอ #{request.requestNo} · ส่งเมื่อ {dateTime.format(new Date(request.createdAt))}</p>
        <h2 className="mt-0.5 truncate text-base font-semibold">{request.personName || "ไม่พบชื่อพนักงาน"}</h2>
      </div>
      <Badge variant="outline" className={STATUS_STYLES[request.status]}>{RESET_STATUS_LABELS[request.status]}</Badge>
    </header>
    <dl className="grid gap-x-6 gap-y-3 p-5 sm:grid-cols-2">
      <Fact icon={Phone} label="เบอร์โทรที่ใช้เข้าแอป">{request.phone}</Fact>
      {request.note && <div className="rounded-xl bg-muted/50 px-3.5 py-3 sm:col-span-2">
        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground"><MessageSquareText className="size-3.5" aria-hidden />ข้อความจากพนักงาน</dt>
        <dd className="mt-1 whitespace-pre-wrap text-sm">{request.note}</dd>
      </div>}
    </dl>
    {request.decisionNote && <p className="mx-5 mb-5 rounded-xl bg-muted/50 px-3.5 py-2.5 text-sm"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    {canDecide && request.status === "pending" && <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3">
      <RequesterDialog request={request} />
      <RejectDialog request={request} />
      <CompleteDialog request={request} />
    </footer>}
  </article>;
}
