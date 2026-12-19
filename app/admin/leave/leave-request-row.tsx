"use client";

import { useActionState, useEffect, useState } from "react";
import type { AdminLeaveRequest } from "@/lib/leave";
import { decideLeaveRequestAction, type LeaveActionState } from "./actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const initialState: LeaveActionState = {};

export function LeaveRequestRow({
  request,
  canDecide,
}: {
  request: AdminLeaveRequest;
  canDecide: boolean;
}) {
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [approveState, approveAction, approvePending] = useActionState(
    decideLeaveRequestAction,
    initialState
  );
  const [rejectState, rejectAction, rejectPending] = useActionState(
    decideLeaveRequestAction,
    initialState
  );

  useEffect(() => {
    if (approveState.notice) {
      toast.success(approveState.notice);
      queueMicrotask(() => setApproving(false));
    } else if (approveState.error) {
      toast.error(approveState.error);
    }
  }, [approveState.notice, approveState.error]);

  useEffect(() => {
    if (rejectState.notice) {
      toast.success(rejectState.notice);
      queueMicrotask(() => setRejecting(false));
    } else if (rejectState.error) {
      toast.error(rejectState.error);
    }
  }, [rejectState.notice, rejectState.error]);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-800 dark:text-slate-100">{request.personName}</p>
          <p className="text-sm text-slate-600 dark:text-slate-300">{request.leaveTypeName}</p>
          <p className="text-xs text-muted-foreground">
            {request.startDate === request.endDate ? request.startDate : `${request.startDate} ถึง ${request.endDate}`}
            {request.dayPart === "am" ? " · ครึ่งเช้า" : request.dayPart === "pm" ? " · ครึ่งบ่าย" : ""}
            {request.days === null ? "" : ` · ${request.days} วัน`}
          </p>
          <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{request.reason}</p>
          {request.attachmentUrl && (
            <a
              href={request.attachmentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary underline"
            >
              ดูไฟล์แนบ
            </a>
          )}
        </div>
        {canDecide && (
          <div className="flex gap-2">
            <Dialog open={approving} onOpenChange={setApproving}>
              <DialogTrigger render={<Button type="button" size="sm" disabled={approvePending || rejectPending} />}>
                อนุมัติ
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>อนุมัติคำขอลาของ {request.personName}</DialogTitle>
                </DialogHeader>
                <form action={approveAction} className="flex flex-col gap-3">
                  <Input type="hidden" name="requestId" value={request.id} />
                  <Input type="hidden" name="decision" value="approved" />
                  <div className="flex flex-col gap-1">
                    <Label>หมายเหตุ (ไม่บังคับ)</Label>
                    <Input name="note" placeholder="หมายเหตุเพิ่มเติม" />
                  </div>
                  {approveState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {approveState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={approvePending} className="self-start">
                    {approvePending ? "กำลังอนุมัติ..." : "ยืนยันอนุมัติ"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
            <Dialog open={rejecting} onOpenChange={setRejecting}>
              <DialogTrigger render={<Button type="button" variant="destructive" size="sm" disabled={approvePending || rejectPending} />}>
                ปฏิเสธ
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>ปฏิเสธคำขอลาของ {request.personName}</DialogTitle>
                </DialogHeader>
                <form action={rejectAction} className="flex flex-col gap-3">
                  <Input type="hidden" name="requestId" value={request.id} />
                  <Input type="hidden" name="decision" value="rejected" />
                  <div className="flex flex-col gap-1">
                    <Label>หมายเหตุ (ไม่บังคับ)</Label>
                    <Input name="note" placeholder="เหตุผลที่ปฏิเสธ" />
                  </div>
                  {rejectState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {rejectState.error}
                    </p>
                  )}
                  <Button type="submit" variant="destructive" disabled={rejectPending} className="self-start">
                    {rejectPending ? "กำลังปฏิเสธ..." : "ยืนยันปฏิเสธ"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>
    </li>
  );
}
