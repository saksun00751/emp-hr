"use client";

import { useActionState, useEffect, useState } from "react";
import { submitKeepingInput } from "./keep-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelReceipt } from "@/lib/fuel/receipts";
import { checkDocumentNoAction, saveReceiptAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import { fmtBaht, fmtLitres, nowLocalInput, toLocalInput } from "./format";

async function saveReceiptWithToast(prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const result = await saveReceiptAction(prev, formData);
  // Toast here, not in an effect: the revalidation may unmount this dialog first.
  if (result.notice) toast.success(result.notice);
  return result;
}

export function ReceiptDialog({
  open,
  onOpenChange,
  receipt,
  defaultDepotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt?: FuelReceipt;
  defaultDepotId?: string;
}) {
  const { options } = useFuelForm();
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveReceiptWithToast, {});
  // Fixed at mount: "now" would otherwise give the input a new default on each render.
  const [initialAt] = useState(() => (receipt ? toLocalInput(receipt.receivedAt) : nowLocalInput()));
  const [litres, setLitres] = useState(receipt ? String(receipt.litres) : "");
  const [unitPrice, setUnitPrice] = useState(receipt ? String(receipt.unitPrice) : "");
  const [docWarning, setDocWarning] = useState<string | null>(null);

  useEffect(() => {
    if (state.notice) {
      queueMicrotask(() => onOpenChange(false));
    }
  }, [state, onOpenChange]);

  const total = Number(litres) * Number(unitPrice);
  const depots = options.depots;
  const editingInactiveDepot = receipt && !depots.some((d) => d.id === receipt.depotId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{receipt ? "แก้ไขรายการซื้อน้ำมันเข้า" : "ซื้อน้ำมันเข้า"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submitKeepingInput(action)} className="flex flex-col gap-3">
          {receipt && <input type="hidden" name="id" value={receipt.id} />}
          {receipt?.attachmentPath && (
            <input type="hidden" name="existingAttachmentPath" value={receipt.attachmentPath} />
          )}

          <div className="flex flex-col gap-1">
            <Label htmlFor="depotId">คลัง</Label>
            <NativeSelect id="depotId" name="depotId" required defaultValue={receipt?.depotId ?? defaultDepotId ?? ""}>
              <NativeSelectOption value="" disabled>
                เลือกคลัง
              </NativeSelectOption>
              {editingInactiveDepot && (
                <NativeSelectOption value={receipt.depotId}>คลังที่ปิดใช้งาน (เดิม)</NativeSelectOption>
              )}
              {depots.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {d.name} · {d.fuelTypeName} · คงเหลือ {fmtLitres(d.balanceLitres)} / ว่าง{" "}
                  {fmtLitres(d.capacityLitres - d.balanceLitres)} ลิตร
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="receivedAt">วันเวลาที่รับ</Label>
            <Input
              id="receivedAt"
              name="receivedAt"
              type="datetime-local"
              required
              defaultValue={initialAt}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="litres">จำนวน (ลิตร)</Label>
              <Input id="litres" name="litres" inputMode="decimal" required value={litres} onChange={(e) => setLitres(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="unitPrice">ราคาต่อลิตร (บาท)</Label>
              <Input id="unitPrice" name="unitPrice" inputMode="decimal" required value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            ยอดรวม: <span className="font-medium text-foreground">{Number.isFinite(total) ? fmtBaht(Math.round(total * 100) / 100) : "-"}</span> บาท
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="supplierName">ผู้ขาย (ไม่บังคับ)</Label>
              <Input id="supplierName" name="supplierName" defaultValue={receipt?.supplierName ?? ""} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="documentNo">เลขที่เอกสาร (ไม่บังคับ)</Label>
              <Input
                id="documentNo"
                name="documentNo"
                defaultValue={receipt?.documentNo ?? ""}
                onBlur={async (e) => setDocWarning(await checkDocumentNoAction(e.target.value, receipt?.id ?? null))}
              />
            </div>
          </div>
          {docWarning && <p className="text-sm text-amber-600 dark:text-amber-400">{docWarning}</p>}

          {receipt?.recordedVia === "app" && (
            <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-2 text-sm">
              <p className="font-medium">บันทึกจากแอป</p>
              {[receipt.attachmentPath, ...receipt.extraAttachmentPaths].some(Boolean) ? (
                <div className="flex flex-wrap gap-2 text-xs">
                  {[receipt.attachmentPath, ...receipt.extraAttachmentPaths].map((path, i) =>
                    path ? (
                      <a key={i} className="underline" href={`/admin/fuel/attachment/receipt/${receipt.id}?n=${i + 1}`} target="_blank">
                        เอกสาร {i + 1}
                      </a>
                    ) : null
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">ไม่มีเอกสารแนบ</p>
              )}
              <p className="text-xs text-muted-foreground">เอกสารเพิ่มเติมจากแอปจะถูกเก็บไว้เมื่อบันทึก</p>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <Label htmlFor="attachment">
              ไฟล์ใบส่งของ/ใบกำกับภาษี {receipt?.attachmentPath ? "(มีไฟล์แล้ว — เลือกใหม่เพื่อแทนที่)" : "(ไม่บังคับ)"}
            </Label>
            <Input id="attachment" name="attachment" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" />
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="note">หมายเหตุ</Label>
            <Input id="note" name="note" defaultValue={receipt?.note ?? ""} />
          </div>

          {state.error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "กำลังบันทึก..." : "บันทึก"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
