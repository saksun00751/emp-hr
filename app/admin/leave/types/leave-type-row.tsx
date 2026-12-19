"use client";

import { useActionState, useEffect, useState } from "react";
import type { AdminLeaveType } from "@/lib/leave-types";
import { RULES_FROM_YEAR } from "@/lib/leave-quota";
import { LeaveRulesDialog } from "./leave-rules-dialog";
import {
  renameLeaveTypeAction,
  setLeaveTypeActiveAction,
  type LeaveTypesActionState,
} from "./actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

const initialState: LeaveTypesActionState = {};

function useToast(state: LeaveTypesActionState, onSuccess?: () => void) {
  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      if (onSuccess) queueMicrotask(onSuccess);
    } else if (state.error) {
      toast.error(state.error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.notice, state.error]);
}

export function LeaveTypeRow({
  leaveType,
  canUpdate,
  canDelete,
}: {
  leaveType: AdminLeaveType;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [renaming, setRenaming] = useState(false);
  const [renameState, renameAction, renamePending] = useActionState(renameLeaveTypeAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setLeaveTypeActiveAction, initialState);

  useToast(renameState, () => setRenaming(false));
  useToast(activeState);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <p className="font-semibold text-slate-800 dark:text-slate-100">{leaveType.name}</p>
            {leaveType.isActive ? (
              <Badge variant="secondary">เปิดใช้งาน</Badge>
            ) : (
              <Badge variant="outline">ปิดใช้งาน</Badge>
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {leaveType.tiers.length === 0
              ? "ยังไม่มีขั้นสิทธิ์"
              : leaveType.tiers
                  .map((t) => `${t.minYears === 0 ? "เริ่มงาน" : `ครบ ${t.minYears} ปี`} ${t.days} วัน`)
                  .join(" · ")}
          </p>
          <p className="text-xs text-muted-foreground">
            {leaveType.carryOverMaxDays > 0 ? `ยกยอดได้ไม่เกิน ${leaveType.carryOverMaxDays} วัน` : "ไม่ยกยอดข้ามปี"}
          </p>
          {leaveType.isActive && leaveType.tiers.length === 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              ยังไม่ได้ตั้งสิทธิ์ ตั้งแต่ปี {RULES_FROM_YEAR} พนักงานจะได้ 0 วัน
            </p>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          {canUpdate && <LeaveRulesDialog leaveType={leaveType} />}

          {canUpdate && (
            <Dialog open={renaming} onOpenChange={setRenaming}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไขชื่อ</DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>แก้ไขชื่อประเภทการลา</DialogTitle>
                </DialogHeader>
                <form action={renameAction} className="flex flex-col gap-3">
                  <input type="hidden" name="leaveTypeId" value={leaveType.id} />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`rename-${leaveType.id}`}>ชื่อประเภทการลา</Label>
                    <Input key={leaveType.name} id={`rename-${leaveType.id}`} name="name" defaultValue={leaveType.name} maxLength={100} required />
                  </div>
                  {renameState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {renameState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={renamePending} className="self-start">
                    {renamePending ? "กำลังบันทึก..." : "บันทึก"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}

          {leaveType.isActive
            ? canDelete && (
                <AlertDialog>
                  <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>
                    ปิดใช้งาน
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>ปิดใช้งาน {leaveType.name}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        พนักงานจะไม่เห็นประเภทนี้ในแอปอีก คำขอลาและโควตาเดิมยังเก็บไว้ และเปิดใช้งานกลับได้ภายหลัง
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                      <form action={activeAction}>
                        <input type="hidden" name="leaveTypeId" value={leaveType.id} />
                        <input type="hidden" name="active" value="no" />
                        <Button type="submit" disabled={activePending} variant="destructive" className="w-full">
                          {activePending ? "กำลังปิดใช้งาน..." : "ยืนยันปิดใช้งาน"}
                        </Button>
                      </form>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )
            : canUpdate && (
                <form action={activeAction}>
                  <input type="hidden" name="leaveTypeId" value={leaveType.id} />
                  <input type="hidden" name="active" value="yes" />
                  <Button type="submit" size="sm" disabled={activePending}>
                    {activePending ? "กำลังเปิด..." : "เปิดใช้งาน"}
                  </Button>
                </form>
              )}
        </div>
      </div>
    </li>
  );
}
