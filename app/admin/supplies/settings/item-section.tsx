"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { AdminSupplyItem, SupplyLookup } from "@/lib/supply-catalog";
import { ActionForm } from "../action-form";
import { deleteItemAction, saveItemAction, toggleItemAction } from "./actions";

function ItemFields({ item, categories, units }: { item?: AdminSupplyItem; categories: SupplyLookup[]; units: SupplyLookup[] }) {
  // Inactive categories/units are only offered when the item already uses them.
  const usable = (rows: SupplyLookup[], currentId?: string) => rows.filter((row) => row.isActive || row.id === currentId);
  return <>
    {item && <input type="hidden" name="id" value={item.id} />}
    <Input name="name" defaultValue={item?.name} placeholder="ชื่อของ" aria-label="ชื่อของ" required maxLength={150} className="min-w-40 flex-1" />
    <NativeSelect name="categoryId" aria-label="ประเภท" required defaultValue={item?.categoryId ?? ""} className="w-40">
      <NativeSelectOption value="" disabled>ประเภท</NativeSelectOption>
      {usable(categories, item?.categoryId).map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}
    </NativeSelect>
    <NativeSelect name="unitId" aria-label="หน่วยนับ" required defaultValue={item?.unitId ?? ""} className="w-32">
      <NativeSelectOption value="" disabled>หน่วย</NativeSelectOption>
      {usable(units, item?.unitId).map((u) => <NativeSelectOption key={u.id} value={u.id}>{u.name}</NativeSelectOption>)}
    </NativeSelect>
    <Input name="lowStockThreshold" type="number" min={0} step={1} defaultValue={item?.lowStockThreshold ?? 0} aria-label="เกณฑ์ใกล้หมด" className="w-28" />
  </>;
}

export function ItemSection({ items, categories, units, canCreate, canUpdate, canDelete }: {
  items: AdminSupplyItem[]; categories: SupplyLookup[]; units: SupplyLookup[]; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  return <section className="admin-panel space-y-3">
    <h2 className="text-lg font-semibold">รายการของ</h2>
    <p className="text-sm text-muted-foreground">ช่องท้ายสุดคือเกณฑ์ใกล้หมด เพิ่มของที่นี่ได้เท่านั้น พนักงานเพิ่มผ่านแอปไม่ได้ จำนวนเริ่มต้นเป็น 0 ให้ไปรับของเข้าที่แท็บคลัง</p>
    {canCreate && <ActionForm action={saveItemAction} className="flex flex-wrap gap-2">
      {(pending) => <><ItemFields categories={categories} units={units} /><Button type="submit" disabled={pending}>เพิ่ม</Button></>}
    </ActionForm>}
    <ul className="divide-y">
      {items.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 py-2">
        {canUpdate ? <ActionForm action={saveItemAction} className="flex flex-1 flex-wrap gap-2">
          {(pending) => <><ItemFields item={item} categories={categories} units={units} /><Button type="submit" size="sm" variant="outline" disabled={pending}>บันทึก</Button></>}
        </ActionForm> : <span className="flex-1">{item.name} · {item.categoryName} · {item.unitName}</span>}
        {!item.isActive && <Badge variant="outline">ปิดใช้งาน</Badge>}
        {canUpdate && <ActionForm action={toggleItemAction}>
          {(pending) => <>
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="active" value={String(!item.isActive)} />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>{item.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</Button>
          </>}
        </ActionForm>}
        {canDelete && <ActionForm action={deleteItemAction}>
          {(pending) => <>
            <input type="hidden" name="id" value={item.id} />
            <Button type="submit" size="sm" variant="destructive" disabled={pending} onClick={(event) => { if (!confirm(`ลบ "${item.name}" ?`)) event.preventDefault(); }}>ลบ</Button>
          </>}
        </ActionForm>}
      </li>)}
    </ul>
  </section>;
}
