"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { AdminSupplyItem, SupplyLookup } from "@/lib/supply-catalog";
import type { SupplyActionState } from "../actions";
import { deleteItemAction, toggleItemAction } from "./catalog-actions";
import { EditItemDialog } from "./edit-item-dialog";
import { StockDialog } from "./stock-dialog";

type DialogState = { itemId: string; kind: "receive" | "adjust" | "edit" } | null;

async function runAction(action: (previous: SupplyActionState, form: FormData) => Promise<SupplyActionState>, fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const result = await action({}, form);
  if (result.error) toast.error(result.error);
  else toast.success(result.notice ?? "สำเร็จ");
}

export function StockList({ items, categories, units, canReceive, canUpdate, canDelete }: {
  items: AdminSupplyItem[]; categories: SupplyLookup[]; units: SupplyLookup[];
  canReceive: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [dialog, setDialog] = useState<DialogState>(null);
  const needle = query.trim().toLowerCase();
  const visible = items.filter((item) => (!needle || item.name.toLowerCase().includes(needle)) && (!categoryId || item.categoryId === categoryId));
  const dialogItem = dialog ? items.find((item) => item.id === dialog.itemId) : undefined;

  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาชื่อของ" aria-label="ค้นหาชื่อของ" className="max-w-xs" />
      <NativeSelect value={categoryId} onChange={(event) => setCategoryId(event.target.value)} aria-label="กรองตามประเภท" className="max-w-52">
        <NativeSelectOption value="">ทุกประเภท</NativeSelectOption>
        {categories.map((category) => <NativeSelectOption key={category.id} value={category.id}>{category.name}</NativeSelectOption>)}
      </NativeSelect>
    </div>
    {visible.length === 0 ? <p className="admin-empty">ไม่พบของตามที่ค้นหา</p> :
      <div className="space-y-2">{visible.map((item) => {
        const canDeleteItem = canDelete && !item.hasHistory;
        return <article key={item.id} className="admin-panel flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            {item.photoUrl
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimizable
              ? <img src={item.photoUrl} alt="" className="h-12 w-12 shrink-0 rounded-md border object-cover" />
              : <div className="h-12 w-12 shrink-0 rounded-md border bg-muted" aria-hidden />}
            <div>
            <p className="font-semibold">{item.name} {!item.isActive && <Badge variant="outline">ปิดใช้งาน</Badge>}</p>
            <p className="text-xs text-muted-foreground">{item.categoryName} · เกณฑ์ใกล้หมด {item.lowStockThreshold} {item.unitName}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-semibold">{item.balance} <span className="text-sm font-normal text-muted-foreground">{item.unitName}</span></span>
            {item.status === "out" ? <Badge variant="destructive">หมด</Badge> : item.status === "low" ? <Badge variant="secondary">ใกล้หมด</Badge> : null}
            {canReceive && <Button type="button" size="sm" onClick={() => setDialog({ itemId: item.id, kind: "receive" })}>รับเข้า</Button>}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" size="sm" variant="outline" aria-label={`เมนูของ ${item.name}`} />}>⋯</DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem render={<Link href={`/admin/supplies/stock?item=${item.id}`} />}>ประวัติ</DropdownMenuItem>
                {canUpdate && <DropdownMenuItem onClick={() => setDialog({ itemId: item.id, kind: "adjust" })}>ปรับยอด</DropdownMenuItem>}
                {canUpdate && <DropdownMenuItem onClick={() => setDialog({ itemId: item.id, kind: "edit" })}>แก้ไข</DropdownMenuItem>}
                {canUpdate && <DropdownMenuItem onClick={() => runAction(toggleItemAction, { id: item.id, active: String(!item.isActive) })}>{item.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</DropdownMenuItem>}
                {canDeleteItem && <DropdownMenuItem variant="destructive" onClick={() => { if (confirm(`ลบ "${item.name}" ?`)) void runAction(deleteItemAction, { id: item.id }); }}>ลบ</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </article>;
      })}</div>}

    {dialogItem && dialog && (dialog.kind === "edit"
      ? <EditItemDialog item={dialogItem} categories={categories} units={units} open onOpenChange={(open) => { if (!open) setDialog(null); }} />
      : <StockDialog itemId={dialogItem.id} itemName={dialogItem.name} unitName={dialogItem.unitName} mode={dialog.kind} open onOpenChange={(open) => { if (!open) setDialog(null); }} />)}
  </div>;
}
