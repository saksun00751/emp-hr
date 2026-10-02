"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, ClipboardList, MapPin, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CORRECTION_KIND_LABELS, CORRECTION_STATUS_LABELS, defaultApprovalTimes, type AdminCorrectionRequest } from "@/lib/attendance-corrections";
import { cn } from "@/lib/utils";
import { APPROVE_BUTTON, CONFIRM_REJECT_BUTTON, Fact, REJECT_BUTTON, STATUS_DONE, STATUS_PENDING, STATUS_REJECTED } from "../_components/request-ui";
import { decideCorrectionAction, type CorrectionActionState } from "./actions";
import { toast } from "sonner";

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
const dateOnly = new Intl.DateTimeFormat("th-TH", { dateStyle: "full", timeZone: "Asia/Bangkok" });
const timeOnly = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });
const initial: CorrectionActionState = {};

/** `YYYY-MM-DDTHH:mm` (Bangkok) → minutes since epoch, for the live "worked" total. */
function localMinutes(value: string): number | null {
  const ms = Date.parse(`${value}:00+07:00`);
  return Number.isNaN(ms) ? null : ms / 60_000;
}

const STATUS_STYLES: Record<AdminCorrectionRequest["status"], string> = {
  pending: STATUS_PENDING, approved: STATUS_DONE, rejected: STATUS_REJECTED, cancelled: "text-muted-foreground",
};

function Details({ request }: { request: AdminCorrectionRequest }) {
  return <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
    <Fact icon={ClipboardList} label="ประเภทคำขอ">{CORRECTION_KIND_LABELS[request.kind]}</Fact>
    <Fact icon={CalendarDays} label="วันที่ขอ">{dateOnly.format(new Date(`${request.workDate}T12:00:00+07:00`))}</Fact>
    <Fact icon={MapPin} label="ไซต์งาน">{request.worksiteName || "—"}</Fact>
    <div className="rounded-xl bg-muted/50 px-3.5 py-3 sm:col-span-2">
      <dt className="text-xs text-muted-foreground">เหตุผลที่พนักงานแจ้ง</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm">{request.reason}</dd>
    </div>
  </dl>;
}

function ApproveDialog({ request }: { request: AdminCorrectionRequest }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(decideCorrectionAction, initial);
  const defaults = useMemo(() => defaultApprovalTimes(request.workDate), [request.workDate]);
  const [clockIn, setClockIn] = useState(defaults.clockIn);
  const [clockOut, setClockOut] = useState(defaults.clockOut);
  useEffect(() => {
    if (state.notice) { toast.success(state.notice); queueMicrotask(() => setOpen(false)); }
    else if (state.error) toast.error(state.error);
  }, [state.notice, state.error]);

  const clockOutOnly = request.kind === "clock_out";
  // A clock-out request closes the day's open record, so the worked total counts from that record's clock-in.
  const openRecord = request.sameDayRecords.find((r) => r.clockOutAt === null);
  const start = clockOutOnly ? (openRecord ? Date.parse(openRecord.clockInAt) / 60_000 : null) : localMinutes(clockIn);
  const end = localMinutes(clockOut);
  const worked = start !== null && end !== null && end > start ? end - start : null;
  const hint = worked === null ? (start !== null && end !== null ? "เวลาเลิกงานต้องหลังเวลาเข้างาน" : "") : `รวมทำงาน ${Math.floor(worked / 60)} ชม. ${worked % 60} นาที`;

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" className={APPROVE_BUTTON} />}>
      <Check aria-hidden />{clockOutOnly ? "อนุมัติและเลือกเวลาเลิกงาน" : "อนุมัติและเลือกเวลา"}
    </DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>อนุมัติคำขอ #{request.requestNo} · {request.personName}</DialogTitle>
        <DialogDescription>{clockOutOnly ? "เลือกเวลาเลิกงานที่จะบันทึกให้พนักงาน (เวลาประเทศไทย)" : "เลือกเวลาเข้างานและเลิกงานที่จะบันทึกให้พนักงาน (เวลาประเทศไทย)"}</DialogDescription>
      </DialogHeader>
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="requestId" value={request.id} />
        <input type="hidden" name="decision" value="approved" />
        <div className="rounded-lg border bg-muted/40 p-3"><Details request={request} /></div>
        {request.sameDayRecords.length > 0 && <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          พนักงานมีบันทึกเวลาวันนั้นอยู่แล้ว: {request.sameDayRecords.map((r) => `${timeOnly.format(new Date(r.clockInAt))}–${r.clockOutAt ? timeOnly.format(new Date(r.clockOutAt)) : "ยังไม่เลิกงาน"}`).join(", ")} {clockOutOnly ? "— เวลาเลิกงานต้องหลังเวลาเข้างานนี้" : "— เลือกเวลาที่ไม่ซ้อนกัน"}
        </p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {!clockOutOnly && <div className="flex flex-col gap-1">
            <Label htmlFor={`in-${request.id}`}>เวลาเข้างาน</Label>
            <Input id={`in-${request.id}`} name="clockIn" type="datetime-local" required value={clockIn} onChange={(e) => setClockIn(e.target.value)} />
          </div>}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`out-${request.id}`}>เวลาเลิกงาน</Label>
            <Input id={`out-${request.id}`} name="clockOut" type="datetime-local" required value={clockOut} onChange={(e) => setClockOut(e.target.value)} />
          </div>
        </div>
        <p aria-live="polite" className={`text-sm ${worked === null && hint ? "text-destructive" : "text-muted-foreground"}`}>{hint || (clockOutOnly ? "ค่าเริ่มต้น 17:00 แก้ได้ตามจริง" : "ค่าเริ่มต้น 08:00–17:00 แก้ได้ตามจริง")}</p>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`note-${request.id}`}>หมายเหตุ (ไม่บังคับ — พนักงานจะเห็น)</Label>
          <Input id={`note-${request.id}`} name="note" maxLength={500} />
        </div>
        <p className="text-xs text-muted-foreground">{clockOutOnly ? "เวลาเลิกงานที่บันทึกจะไม่มี" : "บันทึกที่สร้างจะไม่มี"}พิกัด GPS ของพนักงาน (ใช้ตำแหน่งไซต์งาน) และถูกทำเครื่องหมายว่ามาจากคำขอย้อนหลัง</p>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" disabled={pending || worked === null} className={cn(APPROVE_BUTTON, "self-start")}>{pending ? "กำลังบันทึก..." : "อนุมัติและบันทึกเวลา"}</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

function RejectDialog({ request }: { request: AdminCorrectionRequest }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(decideCorrectionAction, initial);
  useEffect(() => {
    if (state.notice) { toast.success(state.notice); queueMicrotask(() => setOpen(false)); }
    else if (state.error) toast.error(state.error);
  }, [state.notice, state.error]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" variant="outline" className={REJECT_BUTTON} />}><X aria-hidden />ไม่อนุมัติ</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>ไม่อนุมัติคำขอ #{request.requestNo} · {request.personName}</DialogTitle></DialogHeader>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="requestId" value={request.id} />
        <input type="hidden" name="decision" value="rejected" />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`reject-${request.id}`}>เหตุผลที่ไม่อนุมัติ (พนักงานจะเห็น)</Label>
          <Input id={`reject-${request.id}`} name="note" maxLength={500} required />
        </div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" disabled={pending} className={CONFIRM_REJECT_BUTTON}>{pending ? "กำลังบันทึก..." : "ยืนยันไม่อนุมัติ"}</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

export function CorrectionRow({ request, canDecide }: { request: AdminCorrectionRequest; canDecide: boolean }) {
  const approvedTimes = request.status === "approved" && request.approvedClockOutAt
    ? `${request.approvedClockInAt ? `เข้างาน ${dateTime.format(new Date(request.approvedClockInAt))} · ` : ""}เลิกงาน ${dateTime.format(new Date(request.approvedClockOutAt))}`
    : null;
  return <article className="admin-panel flex flex-col">
    <header className="flex flex-wrap items-start justify-between gap-3 border-b bg-muted/30 px-5 py-4">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">คำขอ #{request.requestNo} · ส่งเมื่อ {dateTime.format(new Date(request.createdAt))}</p>
        <h2 className="mt-0.5 truncate text-base font-semibold">{request.personName || "ไม่พบชื่อพนักงาน"}</h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge variant="outline">{CORRECTION_KIND_LABELS[request.kind]}</Badge>
        <Badge variant="outline" className={STATUS_STYLES[request.status]}>{CORRECTION_STATUS_LABELS[request.status]}</Badge>
      </div>
    </header>
    <div className="flex flex-col gap-5 p-5 sm:flex-row">
      {request.photoUrl && <a href={request.photoUrl} target="_blank" rel="noopener noreferrer" aria-label="เปิดรูปที่พนักงานแนบ" className="block size-28 shrink-0 overflow-hidden rounded-xl border bg-muted">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        <img src={request.photoUrl} alt="รูปที่พนักงานแนบ" className="size-full object-cover" loading="lazy" />
      </a>}
      <div className="min-w-0 flex-1"><Details request={request} /></div>
    </div>
    {(approvedTimes || request.decisionNote) && <div className="space-y-2 px-5 pb-5 text-sm">
      {approvedTimes && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"><span className="font-medium">บันทึกเวลาแล้ว</span> · {approvedTimes}</p>}
      {request.decisionNote && <p className="rounded-xl bg-muted/50 px-3.5 py-2.5"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    </div>}
    {canDecide && request.status === "pending" && <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3">
      <RejectDialog request={request} />
      <ApproveDialog request={request} />
    </footer>}
  </article>;
}
