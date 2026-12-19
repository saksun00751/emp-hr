"use client";

import { useActionState, useEffect, useState } from "react";
import type { AdminExpenseCategory } from "@/lib/expense-categories";
import {
  deleteExpenseCategoryAction,
  setExpenseCategoryActiveAction,
  updateExpenseCategoryAction,
  type ExpenseCategoriesActionState,
} from "./actions";
import { ExpenseCategoryFields } from "./category-fields";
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

const initialState: ExpenseCategoriesActionState = {};

function useToast(state: ExpenseCategoriesActionState, onSuccess?: () => void) {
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

export function ExpenseCategoryRow({
  category,
  canUpdate,
  canDelete,
}: {
  category: AdminExpenseCategory;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [editState, editAction, editPending] = useActionState(updateExpenseCategoryAction, initialState);
  const [activeState, activeAction, activePending] = useActionState(setExpenseCategoryActiveAction, initialState);
  const [deleteState, deleteAction, deletePending] = useActionState(deleteExpenseCategoryAction, initialState);

  useToast(editState, () => setEditing(false));
  useToast(activeState);
  useToast(deleteState);

  return (
    <li className="admin-panel flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-slate-800 dark:text-slate-100">{category.name}</p>
            {category.isActive ? <Badge variant="secondary">เปิดใช้งาน</Badge> : <Badge variant="outline">ปิดใช้งาน</Badge>}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            ลำดับ {category.sortOrder} · มีรายการเบิก {category.claimCount} รายการ
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2">
          {canUpdate && (
            <Dialog open={editing} onOpenChange={setEditing}>
              <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>แก้ไข</DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>แก้ไขหมวดค่าใช้จ่าย</DialogTitle>
                </DialogHeader>
                <form key={`${category.name}|${category.sortOrder}`} action={editAction} className="flex flex-col gap-3">
                  <input type="hidden" name="categoryId" value={category.id} />
                  <ExpenseCategoryFields
                    idPrefix={`edit-${category.id}`}
                    defaults={{ name: category.name, sortOrder: category.sortOrder }}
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
            (category.isActive ? (
              <AlertDialog>
                <AlertDialogTrigger render={<Button type="button" variant="outline" size="sm" />}>ปิดใช้งาน</AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>ปิดใช้งาน {category.name}?</AlertDialogTitle>
                    <AlertDialogDescription>
                      พนักงานจะไม่เห็นประเภทนี้ในแอปอีก รายการเบิกเดิมยังเก็บไว้ และเปิดใช้งานกลับได้ภายหลัง
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                    <form action={activeAction}>
                      <input type="hidden" name="categoryId" value={category.id} />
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
                <input type="hidden" name="categoryId" value={category.id} />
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
                  <AlertDialogTitle>ลบ {category.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {category.claimCount > 0
                      ? `มีรายการเบิก ${category.claimCount} รายการใช้ประเภทนี้อยู่ จึงลบไม่ได้ — ให้ปิดใช้งานแทน`
                      : "ลบถาวร กู้คืนไม่ได้"}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
                  {category.claimCount === 0 && (
                    <form action={deleteAction}>
                      <input type="hidden" name="categoryId" value={category.id} />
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
