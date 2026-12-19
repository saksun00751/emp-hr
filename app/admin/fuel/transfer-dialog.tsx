"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { FuelTransfer } from "@/lib/fuel/transfers";
import { saveTransferAction, type FuelActionState } from "./actions";
import { useFuelForm } from "./form-options-context";
import type { DepotOption } from "./form-options";
import { fmtLitres, fmtMeter, nowLocalInput, toLocalInput } from "./format";
import { submitKeepingInput } from "./keep-form";

async function saveTransferWithToast(prev: FuelActionState, formData: FormData): Promise<FuelActionState> {
  const result = await saveTransferAction(prev, formData);
  // Toast here, not in an effect: the revalidation may unmount this dialog first.
  if (result.notice) toast.success(result.notice);
  return result;
}

export function TransferDialog({
  open,
  onOpenChange,
  transfer,
  defaultDepotId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transfer?: FuelTransfer;
  defaultDepotId?: string;
}) {
  const { options } = useFuelForm();
  const [state, action, pending] = useActionState<FuelActionState, FormData>(saveTransferWithToast, {});
  // Fixed at mount: "now" would otherwise give the input a new default on each render.
  const [initialAt] = useState(() => (transfer ? toLocalInput(transfer.transferredAt) : nowLocalInput()));
  const [fromId, setFromId] = useState(transfer?.fromDepotId ?? defaultDepotId ?? "");
  const [toId, setToId] = useState(transfer?.toDepotId ?? "");

  useEffect(() => {
    if (state.notice) queueMicrotask(() => onOpenChange(false));
  }, [state, onOpenChange]);

  // Depots that are no longer active are not in the options; keep the edited
  // transfer's own ends selectable so saving does not silently change them.
  const known = new Map<string, DepotOption>(options.depots.map((d) => [d.id, d]));
  const typeOf = (id: string) => known.get(id)?.fuelTypeId ?? "";
  const missing = (id: string | undefined, otherId: string | undefined): DepotOption[] =>
    transfer && id && !known.has(id)
      ? [{ id, name: "คลังที่ปิดใช้งาน (เดิม)", fuelTypeId: typeOf(otherId ?? ""), fuelTypeName: "", balanceLitres: 0, capacityLitres: 0 }]
      : [];
  const all = [
    ...missing(transfer?.fromDepotId, transfer?.toDepotId),
    ...missing(transfer?.toDepotId, transfer?.fromDepotId),
    ...options.depots,
  ];

  // Same fuel type as whichever side was picked first.
  const fromType = typeOf(fromId);
  const toType = typeOf(toId);
  const sameType = (d: DepotOption, type: string) => !type || !d.fuelTypeId || d.fuelTypeId === type;
  const fromChoices = all.filter((d) => d.id !== toId && sameType(d, toType));
  const toChoices = all.filter((d) => d.id !== fromId && sameType(d, fromType));

  function chooseFrom(id: string) {
    setFromId(id);
    const type = typeOf(id);
    if (toId && type && typeOf(toId) && typeOf(toId) !== type) setToId("");
  }
  function chooseTo(id: string) {
    setToId(id);
    const type = typeOf(id);
    if (fromId && type && typeOf(fromId) && typeOf(fromId) !== type) setFromId("");
  }

  const label = (d: DepotOption) =>
    d.fuelTypeName ? `${d.name} · ${d.fuelTypeName} · คงเหลือ ${fmtLitres(d.balanceLitres)} ลิตร` : d.name;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{transfer ? "แก้ไขรายการย้ายน้ำมัน" : "ย้ายน้ำมันระหว่างคลัง"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submitKeepingInput(action)} className="flex flex-col gap-3">
          {transfer && <input type="hidden" name="id" value={transfer.id} />}
          {transfer?.photoPath && <input type="hidden" name="existingPhotoPath" value={transfer.photoPath} />}

          <div className="flex flex-col gap-1">
            <Label htmlFor="fromDepotId">คลังต้นทาง</Label>
            <NativeSelect id="fromDepotId" name="fromDepotId" required value={fromId} onChange={(e) => chooseFrom(e.target.value)}>
              <NativeSelectOption value="" disabled>
                เลือกคลังต้นทาง
              </NativeSelectOption>
              {fromChoices.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {label(d)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="toDepotId">คลังปลายทาง</Label>
            <NativeSelect id="toDepotId" name="toDepotId" required value={toId} onChange={(e) => chooseTo(e.target.value)}>
              <NativeSelectOption value="" disabled>
                เลือกคลังปลายทาง
              </NativeSelectOption>
              {toChoices.map((d) => (
                <NativeSelectOption key={d.id} value={d.id}>
                  {label(d)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">ย้ายได้เฉพาะคลังที่เป็นน้ำมันชนิดเดียวกัน</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="transferredAt">วันเวลาที่ย้าย</Label>
              <Input
                id="transferredAt"
                name="transferredAt"
                type="datetime-local"
                required
                defaultValue={initialAt}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="litres">จำนวน (ลิตร)</Label>
              <Input id="litres" name="litres" inputMode="decimal" required defaultValue={transfer ? String(transfer.litres) : ""} />
              {transfer && transfer.meterBefore !== null && transfer.meterAfter !== null && (
                <p className="text-xs text-muted-foreground">
                  มิเตอร์ {fmtMeter(transfer.meterBefore)} → {fmtMeter(transfer.meterAfter)} (แก้ไขไม่ได้) — หากเปลี่ยนจำนวนลิตร
                  ระบบจะล้างค่ามิเตอร์นี้
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="photo">รูปหลักฐาน {transfer?.photoPath ? "(มีรูปแล้ว — เลือกใหม่เพื่อแทนที่)" : "(ไม่บังคับ)"}</Label>
            <Input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" />
            {transfer && (transfer.photoPath || transfer.extraPhotoPaths.length > 0) && (
              <p className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                รูปที่มี:
                {[transfer.photoPath, ...transfer.extraPhotoPaths].map((path, i) =>
                  path ? (
                    <a key={i} className="underline" href={`/admin/fuel/attachment/transfer/${transfer.id}?n=${i + 1}`} target="_blank">
                      รูป {i + 1}
                    </a>
                  ) : null
                )}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="note">หมายเหตุ</Label>
            <Input id="note" name="note" defaultValue={transfer?.note ?? ""} />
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
