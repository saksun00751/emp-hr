"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { AdminSupplyItem, SupplyLookup } from "@/lib/supply-catalog";
import { ActionForm } from "../action-form";
import { updateItemAction } from "./catalog-actions";

export function EditItemDialog({ item, categories, units, open, onOpenChange }: {
  item: AdminSupplyItem; categories: SupplyLookup[]; units: SupplyLookup[]; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  // Inactive categories/units are offered only when this item already uses them.
  const usable = (rows: SupplyLookup[], currentId: string) => rows.filter((row) => row.isActive || row.id === currentId);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>แก้ไข: {item.name}</DialogTitle></DialogHeader>
      <ActionForm action={updateItemAction} className="flex flex-col gap-3" onDone={() => onOpenChange(false)}>
        {(pending) => <>
          <input type="hidden" name="id" value={item.id} />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`edit-name-${item.id}`}>ชื่อของ</Label>
            <Input id={`edit-name-${item.id}`} name="name" defaultValue={item.name} required maxLength={150} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`edit-cat-${item.id}`}>ประเภท</Label>
            <NativeSelect id={`edit-cat-${item.id}`} name="categoryId" required defaultValue={item.categoryId}>
              {usable(categories, item.categoryId).map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`edit-unit-${item.id}`}>หน่วยนับ</Label>
            <NativeSelect id={`edit-unit-${item.id}`} name="unitId" required defaultValue={item.unitId}>
              {usable(units, item.unitId).map((u) => <NativeSelectOption key={u.id} value={u.id}>{u.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`edit-threshold-${item.id}`}>เกณฑ์ใกล้หมด</Label>
            <Input id={`edit-threshold-${item.id}`} name="lowStockThreshold" type="number" min={0} step={1} defaultValue={item.lowStockThreshold} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`edit-photo-${item.id}`}>{item.photoUrl ? "เปลี่ยนรูป" : "เพิ่มรูป"}</Label>
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimizable */}
            {item.photoUrl && <img src={item.photoUrl} alt={item.name} className="h-24 w-24 rounded-md border object-cover" />}
            <Input id={`edit-photo-${item.id}`} name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
            <p className="text-xs text-muted-foreground">JPG, PNG หรือ WEBP ไม่เกิน 5 MB</p>
            {item.photoUrl && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="removePhoto" /> ลบรูปเดิม (ถ้าไม่ได้เลือกรูปใหม่)</label>}
          </div>
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "บันทึก"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}
