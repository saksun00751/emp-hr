"use client";

import { useActionState, useEffect, useState } from "react";
import { deleteAttendanceAction, updateAttendanceAction, type AttendanceActionState } from "./actions";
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

const initialState: AttendanceActionState = {};

export interface AttendanceRowSummary {
  id: string;
  personName: string;
  dateLabel: string;
  /** Bangkok local `YYYY-MM-DDTHH:mm` values for the inputs. */
  clockInLocal: string;
  clockOutLocal: string | null;
  timesLabel: string;
}

export function AttendanceRowActions({
  record,
  maxLocal,
  canUpdate,
  canDelete,
}: {
  record: AttendanceRowSummary;
  /** "now" in Bangkok local time, the upper bound for the inputs. */
  maxLocal: string;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [updateState, updateAction, updatePending] = useActionState(updateAttendanceAction, initialState);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteAttendanceAction, initialState);
  const isOpen = record.clockOutLocal === null;

  useEffect(() => {
    if (updateState.notice) {
      toast.success(updateState.notice);
      queueMicrotask(() => setEditing(false));
    } else if (updateState.error) {
      toast.error(updateState.error);
    }
  }, [updateState.notice, updateState.error]);

  useEffect(() => {
    if (deleteState.notice) toast.success(deleteState.notice);
    else if (deleteState.error) toast.error(deleteState.error);
  }, [deleteState.notice, deleteState.error]);

  if (!canUpdate && !canDelete) return null;

  return (
    <div className="flex justify-end gap-2">
      {canUpdate && (
        <Dialog open={editing} onOpenChange={setEditing}>
          <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>แก้ไขเวลา · {record.personName}</DialogTitle>
            </DialogHeader>
            <form key={`${record.clockInLocal}|${record.clockOutLocal}`} action={updateAction} className="flex flex-col gap-3">
              <input type="hidden" name="recordId" value={record.id} />
              <div className="flex flex-col gap-1">
                <Label htmlFor={`in-${record.id}`}>เวลาเข้างาน</Label>
                <Input
                  id={`in-${record.id}`}
                  name="clockIn"
                  type="datetime-local"
                  defaultValue={record.clockInLocal}
                  max={maxLocal}
                  required
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`out-${record.id}`}>เวลาเลิกงาน{isOpen ? " (ไม่บังคับ)" : ""}</Label>
                <Input
                  id={`out-${record.id}`}
                  name="clockOut"
                  type="datetime-local"
                  defaultValue={record.clockOutLocal ?? ""}
                  max={maxLocal}
                  required={!isOpen}
                />
                {isOpen && (
                  <p className="text-xs text-muted-foreground">
                    พนักงานยังไม่ได้เลิกงาน — ถ้ากรอกเวลาเลิกงาน ระบบจะปิดบันทึกนี้ และใช้ตำแหน่ง GPS ตอนเข้างานเป็นตำแหน่งเลิกงาน
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground">เวลาตามเขตเวลากรุงเทพฯ · ตำแหน่ง GPS ที่บันทึกไว้จะไม่ถูกเปลี่ยน</p>
              {updateState.error && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  {updateState.error}
                </p>
              )}
              <Button type="submit" disabled={updatePending} className="self-start">
                {updatePending ? "กำลังบันทึก..." : "บันทึก"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {canDelete && (
        <AlertDialog>
          <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>ลบ</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>ลบบันทึกของ {record.personName}?</AlertDialogTitle>
              <AlertDialogDescription>
                {record.dateLabel} · {record.timesLabel} — บันทึกเวลาและตำแหน่ง GPS จะถูกลบถาวร ไม่สามารถกู้คืนได้
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
              <form action={deleteAction}>
                <input type="hidden" name="recordId" value={record.id} />
                <Button type="submit" disabled={deletePending} variant="destructive" className="w-full">
                  {deletePending ? "กำลังลบ..." : "ยืนยันลบ"}
                </Button>
              </form>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
