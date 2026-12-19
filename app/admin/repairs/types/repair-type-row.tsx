"use client";

import { useActionState, useEffect, useState } from "react";
import type { AdminRepairType } from "@/lib/repair-types";
import {
  deleteRepairTypeAction,
  setRepairTypeActiveAction,
  updateRepairTypeAction,
  type RepairTypesActionState,
} from "./actions";
import { RepairTypeFields } from "./repair-type-fields";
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
import { toast } from "sonner";

const initialState: RepairTypesActionState = {};

function useToast(state: RepairTypesActionState, onSuccess?: () => void) {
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

export function RepairTypeRow({
  repairType,
  canUpdate,
  canDelete,
}: {
  repairType: AdminRepairType;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [editState, editAction, editPending] = useActionState(updateRepairTypeAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setRepairTypeActiveAction, initialState);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteRepairTypeAction, initialState);

  useToast(editState, () => setEditing(false));
  useToast(activeState);
  useToast(deleteState);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-slate-800 dark:text-slate-100">{repairType.name}</p>
            {repairType.isActive ? <Badge variant="secondary">เปิดใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            ลำดับ {repairType.sortOrder} · มีรายการแจ้งซ่อม {repairType.requestCount} รายการ
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          {canUpdate && (
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>แก้ไขประเภทการซ่อม</DialogTitle>
                </DialogHeader>
                <form key={`${repairType.name}|${repairType.sortOrder}`} action={editAction} className="flex flex-col gap-3">
                  <input type="hidden" name="repairTypeId" value={repairType.id} />
                  <RepairTypeFields
                    idPrefix={`edit-${repairType.id}`}
                    defaults={{ name: repairType.name, sortOrder: repairType.sortOrder }}
                  />
                  {editState.error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {editState.error}
                    </p>
                  )}
                  <Button type="submit" disabled={editPending} className="self-start">
                    {editPending ? "กำลังบันทึก..." : "บันทึก"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          )}

          {canUpdate &&
            (repairType.isActive ? (
              <AlertDialog>
                <AlertDialogTrigger render={<Button type="button" variant="outline" size="sm" />}>ปิดใช้งาน</AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>ปิดใช้งาน {repairType.name}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      พนักงานจะไม่เห็นประเภทนี้ในแอปอีก รายการแจ้งซ่อมเดิมยังเก็บไว้ และเปิดใช้งานกลับได้ภายหลัง
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                    <form action={activeAction}>
                      <input type="hidden" name="repairTypeId" value={repairType.id} />
                      <input type="hidden" name="active" value="no" />
                      <Button type="submit" disabled={activePending} className="w-full">
                        {activePending ? "กำลังปิดใช้งาน..." : "ยืนยันปิดใช้งาน"}
                      </Button>
                    </form>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              <form action={activeAction}>
                <input type="hidden" name="repairTypeId" value={repairType.id} />
                <input type="hidden" name="active" value="yes" />
                <Button type="submit" size="sm" disabled={activePending}>
                  {activePending ? "กำลังเปิด..." : "เปิดใช้งาน"}
                </Button>
              </form>
            ))}

          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger render={<Button type="button" variant="destructive" size="sm" />}>ลบ</AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>ลบ {repairType.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {repairType.requestCount > 0
                      ? `มีรายการแจ้งซ่อม ${repairType.requestCount} รายการใช้ประเภทนี้อยู่ จึงลบไม่ได้ — ให้ปิดใช้งานแทน`
                      : "ลบถาวร กู้คืนไม่ได้"}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                  {repairType.requestCount === 0 && (
                    <form action={deleteAction}>
                      <input type="hidden" name="repairTypeId" value={repairType.id} />
                      <Button type="submit" variant="destructive" disabled={deletePending} className="w-full">
                        {deletePending ? "กำลังลบ..." : "ยืนยันลบ"}
                      </Button>
                    </form>
                  )}
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>
    </li>
  );
}
