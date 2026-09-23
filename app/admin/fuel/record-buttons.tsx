"use client";

import { useActionState, useEffect, useState } from "react";
import { Fuel, PackagePlus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { FuelIssue } from "@/lib/fuel/issues";
import type { FuelReceipt } from "@/lib/fuel/receipts";
import { deleteRecordAction, loadRecordAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { IssueDialog } from "./issue-dialog";
import { ReceiptDialog } from "./receipt-dialog";

export function NewRecordButtons({ defaultDepotId }: { defaultDepotId?: string }) {
  const { can } = useFuelForm();
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  // Remount the dialog each time it opens so the form starts clean.
  const [key, setKey] = useState(0);

  return (
    <div className="flex flex-wrap gap-2">
      {can.receiptCreate && (
        <Button onClick={() => { setKey((k) => k + 1); setReceiptOpen(true); }}>
          <PackagePlus /> รับน้ำมัน
        </Button>
      )}
      {can.issueCreate && (
        <Button variant="outline" onClick={() => { setKey((k) => k + 1); setIssueOpen(true); }}>
          <Fuel /> จ่ายน้ำมัน
        </Button>
      )}
      {receiptOpen && <ReceiptDialog key={`r${key}`} open onOpenChange={setReceiptOpen} defaultDepotId={defaultDepotId} />}
      {issueOpen && <IssueDialog key={`i${key}`} open onOpenChange={setIssueOpen} defaultDepotId={defaultDepotId} />}
    </div>
  );
}

export function RecordRowActions({ kind, id }: { kind: "receipt" | "issue"; id: string }) {
  const { can } = useFuelForm();
  const canEdit = kind === "receipt" ? can.receiptUpdate : can.issueUpdate;
  const canDelete = kind === "receipt" ? can.receiptDelete : can.issueDelete;
  const [record, setRecord] = useState<{ receipt?: FuelReceipt; issue?: FuelIssue } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<FuelActionState, FormData>(deleteRecordAction, {});

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      queueMicrotask(() => setConfirming(false));
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state]);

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

      {record?.receipt && <ReceiptDialog open receipt={record.receipt} onOpenChange={(o) => !o && setRecord(null)} />}
      {record?.issue && <IssueDialog open issue={record.issue} onOpenChange={(o) => !o && setRecord(null)} />}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>ลบรายการ{kind === "receipt" ? "รับ" : "จ่าย"}น้ำมัน?</DialogTitle>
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
