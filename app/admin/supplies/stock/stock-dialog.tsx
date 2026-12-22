"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionForm } from "../action-form";
import { stockAction } from "./actions";

export function StockDialog({ itemId, itemName, unitName, mode }: { itemId: string; itemName: string; unitName: string; mode: "receive" | "adjust" }) {
  const [open, setOpen] = useState(false);
  const receiving = mode === "receive";
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" size="sm" variant={receiving ? "default" : "outline"} />}>{receiving ? "รับเข้า" : "ปรับยอด"}</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{receiving ? "รับของเข้าคลัง" : "ปรับยอดสต็อก"}: {itemName}</DialogTitle></DialogHeader>
      <ActionForm action={stockAction} className="flex flex-col gap-3" onDone={() => setOpen(false)}>
        {(pending) => <>
          <input type="hidden" name="itemId" value={itemId} />
          <input type="hidden" name="mode" value={mode} />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`stock-qty-${mode}-${itemId}`}>{receiving ? `จำนวนที่รับ (${unitName})` : `ส่วนต่าง (${unitName}) เช่น -3 หรือ 2`}</Label>
            <Input id={`stock-qty-${mode}-${itemId}`} name="qty" type="number" step={1} min={receiving ? 1 : undefined} required />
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
