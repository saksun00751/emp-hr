"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Fuel, PackagePlus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FuelIssue } from "@/lib/fuel/issues";
import type { FuelReceipt } from "@/lib/fuel/receipts";
import type { FuelTransfer } from "@/lib/fuel/transfers";
import { deleteRecordAction, loadRecordAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { IssueDialog } from "./issue-dialog";
import { ReceiptDialog } from "./receipt-dialog";
import { TransferDialog } from "./transfer-dialog";

async function deleteWithToast(prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const result = await deleteRecordAction(prev, formData);
  // Toast here, not in an effect: the revalidation unmounts the row before effects run.
  if (result.notice) toast.success(result.notice);
  else if (result.error) toast.error(result.error);
  return result;
}

export function NewRecordButtons({ defaultDepotId }: { defaultDepotId?: string }) {
  const { can } = useFuelForm();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  // Remount the dialog each time it opens so the form starts clean.
  const [key, setKey] = useState(0);
  const closeReceipt = useCallback((o: boolean) => setReceiptOpen(o), []);
  const closeIssue = useCallback((o: boolean) => setIssueOpen(o), []);
  const closeTransfer = useCallback((o: boolean) => setTransferOpen(o), []);

  return (
    <div className="flex flex-wrap gap-2">
      {can.receiptCreate && (
        <Button onClick={() => { setKey((k) => k + 1); setReceiptOpen(true); }}>
          <PackagePlus /> ซื้อน้ำมันเข้า
        </Button>
      )}
      {can.issueCreate && (
        <Button variant="outline" onClick={() => { setKey((k) => k + 1); setIssueOpen(true); }}>
          <Fuel /> จ่ายน้ำมัน
        </Button>
      )}
      {can.receiptCreate && (
        <Button variant="outline" onClick={() => { setKey((k) => k + 1); setTransferOpen(true); }}>
          <ArrowLeftRight /> ย้ายน้ำมัน
        </Button>
      )}
      {receiptOpen && <ReceiptDialog key={`r${key}`} open onOpenChange={closeReceipt} defaultDepotId={defaultDepotId} />}
      {issueOpen && <IssueDialog key={`i${key}`} open onOpenChange={closeIssue} defaultDepotId={defaultDepotId} />}
      {transferOpen && <TransferDialog key={`t${key}`} open onOpenChange={closeTransfer} defaultDepotId={defaultDepotId} />}
    </div>
  );
}

export function RecordRowActions({ kind, id }: { kind: "receipt" | "issue" | "transfer"; id: string }) {
  const { can } = useFuelForm();
  const canEdit = kind === "receipt" ? can.receiptUpdate : kind === "transfer" ? can.transferUpdate : can.issueUpdate;
  const canDelete = kind === "receipt" ? can.receiptDelete : kind === "transfer" ? can.transferDelete : can.issueDelete;
  const [record, setRecord] = useState<{ receipt?: FuelReceipt; issue?: FuelIssue; transfer?: FuelTransfer } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<FuelActionState, FormData>(deleteWithToast, {});

  useEffect(() => {
    if (state.notice) queueMicrotask(() => setConfirming(false));
  }, [state]);

  const closeEdit = useCallback((o: boolean) => {
    if (!o) setRecord(null);
  }, []);

  async function openEdit() {
    const result = await loadRecordAction(kind, id);
    if (result.error) toast.error(result.error);
    else setRecord(result);
  }

  if (!canEdit && !canDelete) return null;

  return (
    <div className="flex justify-end gap-1">
      {canEdit && (
        <Button size="icon-sm" variant="ghost" aria-label="แก้ไข" onClick={openEdit}>
          <Pencil />
        </Button>
      )}
      {canDelete && (
        <Button size="icon-sm" variant="ghost" aria-label="ลบ" onClick={() => setConfirming(true)}>
          <Trash2 />
        </Button>
      )}

      {record?.receipt && <ReceiptDialog open receipt={record.receipt} onOpenChange={closeEdit} />}
      {record?.issue && <IssueDialog open issue={record.issue} onOpenChange={closeEdit} />}
      {record?.transfer && <TransferDialog open transfer={record.transfer} onOpenChange={closeEdit} />}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>ลบรายการ{kind === "receipt" ? "รับ" : kind === "transfer" ? "ย้าย" : "จ่าย"}น้ำมัน?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">ยอดคงเหลือของคลังจะถูกคำนวณใหม่ ระบบเก็บประวัติการลบไว้ใน audit log</p>
          <form action={action}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={id} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                ยกเลิก
              </Button>
              <Button type="submit" variant="destructive" disabled={pending}>
                {pending ? "กำลังลบ..." : "ลบ"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
