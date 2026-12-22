"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ActionForm } from "../action-form";
import { createItemAction } from "./catalog-actions";

const NEW = "__new__";

/** Pick an existing category/unit, or choose "create new" and type its name in the same field group. */
function LookupPicker({ label, idName, newName, options }: { label: string; idName: string; newName: string; options: { id: string; name: string }[] }) {
  const [value, setValue] = useState(options.length ? "" : NEW);
  return <div className="flex flex-col gap-1">
    <Label htmlFor={`add-${idName}`}>{label}</Label>
    <NativeSelect id={`add-${idName}`} name={idName} required value={value} onChange={(event) => setValue(event.target.value)}>
      <NativeSelectOption value="" disabled>เลือก{label}</NativeSelectOption>
      {options.map((option) => <NativeSelectOption key={option.id} value={option.id}>{option.name}</NativeSelectOption>)}
      <NativeSelectOption value={NEW}>＋ สร้าง{label}ใหม่…</NativeSelectOption>
    </NativeSelect>
    {value === NEW && <Input name={newName} placeholder={`ชื่อ${label}ใหม่`} aria-label={`ชื่อ${label}ใหม่`} required maxLength={100} autoFocus />}
  </div>;
}

export function AddItemDialog({ categories, units, label = "เพิ่มของ" }: {
  categories: { id: string; name: string }[]; units: { id: string; name: string }[]; label?: string;
}) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" />}>{label}</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>เพิ่มของ</DialogTitle></DialogHeader>
      <ActionForm action={createItemAction} className="flex flex-col gap-3" onDone={() => setOpen(false)}>
        {(pending) => <>
          <div className="flex flex-col gap-1">
            <Label htmlFor="add-name">ชื่อของ</Label>
            <Input id="add-name" name="name" required maxLength={150} autoFocus />
          </div>
          <LookupPicker label="ประเภท" idName="categoryId" newName="newCategoryName" options={categories} />
          <LookupPicker label="หน่วยนับ" idName="unitId" newName="newUnitName" options={units} />
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="add-threshold">เกณฑ์ใกล้หมด</Label>
              <Input id="add-threshold" name="lowStockThreshold" type="number" min={0} step={1} defaultValue={0} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="add-opening">จำนวนตั้งต้น</Label>
              <Input id="add-opening" name="openingQty" type="number" min={0} step={1} defaultValue={0} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="add-photo">รูปของ (ไม่บังคับ)</Label>
            <Input id="add-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp" />
            <p className="text-xs text-muted-foreground">JPG, PNG หรือ WEBP ไม่เกิน 5 MB</p>
          </div>
          <p className="text-xs text-muted-foreground">จำนวนตั้งต้นจะบันทึกเป็นรายการรับเข้า “ยอดตั้งต้น” ในประวัติ</p>
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "เพิ่มของ"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}
