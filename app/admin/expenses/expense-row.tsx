"use client";

import { useActionState, useEffect, useState } from "react";
import { EXPENSE_STATUS_LABELS, type AdminExpenseClaim } from "@/lib/expenses";
import { decideExpenseAction, type ExpenseActionState } from "./actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TableCell, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

const initialState: ExpenseActionState = {};

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
const dateOnly = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeZone: "UTC" });
const formatDate = (ymd: string) => dateOnly.format(new Date(`${ymd}T00:00:00Z`));
const baht = (v: number) => `฿${v.toLocaleString("th-TH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function DecisionDialog({
  request,
  decision,
  disabled,
}: {
  request: AdminExpenseClaim;
  decision: "approved" | "rejected";
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(decideExpenseAction, initialState);
  const approving = decision === "approved";

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setOpen(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button type="button" size="sm" variant={approving ? "default" : "destructive"} disabled={disabled} />}
      >
        {approving ? "อนุมัติ" : "ไม่อนุมัติ"}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {approving ? "อนุมัติ" : "ไม่อนุมัติ"}รายการเบิก #{request.claimNo} · {baht(request.amount)}
          </DialogTitle>
        </DialogHeader>
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="claimId" value={request.id} />
          <input type="hidden" name="decision" value={decision} />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`note-${decision}-${request.id}`}>{approving ? "หมายเหตุ (ไม่บังคับ)" : "เหตุผลที่ไม่อนุมัติ (พนักงานจะเห็น)"}</Label>
            <Input id={`note-${decision}-${request.id}`} name="note" maxLength={2000} required={!approving} />
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" variant={approving ? "default" : "destructive"} disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : approving ? "ยืนยันอนุมัติ" : "ยืนยันไม่อนุมัติ"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DetailDialog({ request }: { request: AdminExpenseClaim }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>รายละเอียด</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            เบิกค่าใช้จ่าย #{request.claimNo} · {baht(request.amount)}
          </DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">ผู้ขอ</dt>
          <dd>{request.personName || "—"}</dd>
          <dt className="text-muted-foreground">ประเภท</dt>
          <dd>{request.categoryName}</dd>
          <dt className="text-muted-foreground">วันที่ใช้จ่าย</dt>
          <dd>{formatDate(request.expenseDate)}</dd>
          <dt className="text-muted-foreground">บันทึกเมื่อ</dt>
          <dd>{formatDateTime(request.createdAt)}</dd>
          <dt className="text-muted-foreground">รายละเอียด</dt>
          <dd className="whitespace-pre-line">{request.description}</dd>
          <dt className="text-muted-foreground">สถานะ</dt>
          <dd>
            {EXPENSE_STATUS_LABELS[request.status]}
            {request.decidedAt ? ` · ${formatDateTime(request.decidedAt)}` : ""}
          </dd>
          {request.decisionNote && (
            <>
              <dt className="text-muted-foreground">หมายเหตุ</dt>
              <dd className="whitespace-pre-line">{request.decisionNote}</dd>
            </>
          )}
        </dl>
        {request.photoUrls.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {request.photoUrls.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="overflow-hidden rounded-lg border bg-muted" aria-label={`ดูรูปที่ ${i + 1}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                <img src={url} alt={`รูปที่ ${i + 1}`} className="size-24 object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ExpenseRow({ request, canDecide }: { request: AdminExpenseClaim; canDecide: boolean }) {
  const pending = request.status === "pending";

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap font-medium">#{request.claimNo}</TableCell>
      <TableCell className="whitespace-nowrap">{formatDate(request.expenseDate)}</TableCell>
      <TableCell>{request.personName || "—"}</TableCell>
      <TableCell>{request.categoryName}</TableCell>
      <TableCell className="max-w-[16rem]">
        <p className="truncate" title={request.description}>{request.description}</p>
        <p className="text-xs text-muted-foreground">รูปหลักฐาน {request.photoUrls.length} รูป</p>
      </TableCell>
      <TableCell className="whitespace-nowrap text-right font-medium">{baht(request.amount)}</TableCell>
      <TableCell>
        <Badge variant={pending ? "secondary" : "outline"}>{EXPENSE_STATUS_LABELS[request.status]}</Badge>
      </TableCell>
      <TableCell>
        <div className="flex justify-end gap-2">
          <DetailDialog request={request} />
          {canDecide && pending && (
            <>
              <DecisionDialog request={request} decision="approved" disabled={false} />
              <DecisionDialog request={request} decision="rejected" disabled={false} />
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
