"use client";

import { useActionState, useEffect, useState } from "react";
import type { AdminLeaveType, LeaveTypeBalanceRow } from "@/lib/leave-types";
import { MAX_BALANCE_DAYS } from "@/lib/leave-types";
import {
  renameLeaveTypeAction,
  saveBalancesAction,
  setBalanceForAllAction,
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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

function formatDays(days: number) {
  return Number.isInteger(days) ? String(days) : days.toFixed(1);
}

export function LeaveTypeRow({
  leaveType,
  balances,
  canUpdate,
  canDelete,
}: {
  leaveType: AdminLeaveType;
  balances: LeaveTypeBalanceRow[];
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [renaming, setRenaming] = useState(false);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [renameState, renameAction, renamePending] = useActionState(renameLeaveTypeAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setLeaveTypeActiveAction, initialState);
  const [saveState, saveAction, savePending] = useActionState(saveBalancesAction, initialState);
  const [allState, allAction, allPending] = useActionState(setBalanceForAllAction, initialState);

  useToast(renameState, () => setRenaming(false));
  useToast(activeState);
  useToast(saveState);
  useToast(allState);

  const withQuota = balances.filter((b) => b.remainingDays !== null).length;
  const missing = balances.length - withQuota;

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
            มีโควตา {withQuota} จาก {balances.length} คน
          </p>
          {leaveType.isActive && missing > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              พนักงาน {missing} คนยังไม่มีโควตา จึงยื่นลาประเภทนี้ไม่ได้
            </p>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          <Dialog open={quotaOpen} onOpenChange={setQuotaOpen}>
            <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
              {canUpdate ? "จัดการโควตา" : "ดูโควตา"}
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>โควตา {leaveType.name}</DialogTitle>
              </DialogHeader>

              {canUpdate && (
                <form action={allAction} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
                  <input type="hidden" name="leaveTypeId" value={leaveType.id} />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`all-days-${leaveType.id}`}>ตั้งให้ทุกคน (วัน)</Label>
                    <Input
                      id={`all-days-${leaveType.id}`}
                      name="days"
                      type="number"
                      min={0}
                      max={MAX_BALANCE_DAYS}
                      step={0.5}
                      className="w-28"
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`all-mode-${leaveType.id}`}>ใช้กับ</Label>
                    <NativeSelect id={`all-mode-${leaveType.id}`} name="overwrite" defaultValue="no">
                      <NativeSelectOption value="no">เฉพาะคนที่ยังไม่มีโควตา</NativeSelectOption>
                      <NativeSelectOption value="yes">ทุกคน (เขียนทับค่าเดิม)</NativeSelectOption>
                    </NativeSelect>
                  </div>
                  <Button type="submit" size="sm" disabled={allPending}>
                    {allPending ? "กำลังตั้ง..." : "ตั้งโควตา"}
                  </Button>
                </form>
              )}

              {balances.length === 0 ? (
                <p className="text-sm text-muted-foreground">ยังไม่มีพนักงานที่สถานะทดลองงาน/ทำงานอยู่</p>
              ) : (
                <form action={saveAction} className="flex flex-col gap-3">
                  <input type="hidden" name="leaveTypeId" value={leaveType.id} />
                  <div className="max-h-[50vh] overflow-y-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>พนักงาน</TableHead>
                          <TableHead>ตำแหน่ง</TableHead>
                          <TableHead className="w-32 text-right">คงเหลือ (วัน)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {balances.map((b) => {
                          const original = b.remainingDays === null ? "" : formatDays(b.remainingDays);
                          return (
                            <TableRow key={b.personId}>
                              <TableCell className="font-medium">{b.personName}</TableCell>
                              <TableCell className="text-muted-foreground">{b.position ?? "—"}</TableCell>
                              <TableCell className="text-right">
                                {canUpdate ? (
                                  <>
                                    <input type="hidden" name={`orig:${b.personId}`} value={original} />
                                    <Input
                                      name={`days:${b.personId}`}
                                      type="number"
                                      min={0}
                                      max={MAX_BALANCE_DAYS}
                                      step={0.5}
                                      defaultValue={original}
                                      placeholder="ไม่มี"
                                      aria-label={`โควตาของ ${b.personName}`}
                                      className="ml-auto w-24 text-right"
                                    />
                                  </>
                                ) : (
                                  original || "—"
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  {canUpdate && (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        ช่องว่าง = ยังไม่มีโควตา · การอนุมัติคำขอลาจะหักจากยอดนี้อัตโนมัติ
                      </p>
                      <Button type="submit" disabled={savePending}>
                        {savePending ? "กำลังบันทึก..." : "บันทึกโควตา"}
                      </Button>
                    </div>
                  )}
                </form>
              )}
            </DialogContent>
          </Dialog>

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
                    <Input id={`rename-${leaveType.id}`} name="name" defaultValue={leaveType.name} maxLength={100} required />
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
