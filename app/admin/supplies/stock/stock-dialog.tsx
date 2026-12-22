"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionForm } from "../action-form";
import { stockAction } from "./actions";

/** Receive or adjust stock. Opened by the row's buttons/menu, so it has no trigger of its own. */
export function StockDialog({ itemId, itemName, unitName, mode, open, onOpenChange }: {
  itemId: string; itemName: string; unitName: string; mode: "receive" | "adjust"; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const receiving = mode === "receive";
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{receiving ? "รับของเข้าคลัง" : "ปรับยอดสต็อก"}: {itemName}</DialogTitle></DialogHeader>
      <ActionForm action={stockAction} className="flex flex-col gap-3" onDone={() => onOpenChange(false)}>
        {(pending) => <>
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="mode" value={mode} />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`stock-qty-${mode}-${itemId}`}>{receiving ? `จำนวนที่รับ (${unitName})` : `ส่วนต่าง (${unitName}) เช่น -3 หรือ 2`}</Label>
            <Input id={`stock-qty-${mode}-${itemId}`} name="qty" type="number" step={1} min={receiving ? 1 : undefined} required autoFocus />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`stock-note-${mode}-${itemId}`}>{receiving ? "หมายเหตุ (ไม่บังคับ)" : "เหตุผล (จำเป็น)"}</Label>
            <Input id={`stock-note-${mode}-${itemId}`} name="note" maxLength={500} required={!receiving} />
          </div>
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}
