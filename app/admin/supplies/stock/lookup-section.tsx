"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LookupTable, SupplyLookup } from "@/lib/supply-catalog";
import { ActionForm } from "../action-form";
import { deleteLookupAction, saveLookupAction, toggleLookupAction } from "./catalog-actions";

export function LookupSection({ title, table, rows, canCreate, canUpdate, canDelete }: {
  title: string; table: LookupTable; rows: SupplyLookup[]; canCreate: boolean; canUpdate: boolean; canDelete: boolean;
}) {
  return <section className="admin-panel space-y-3">
    <h2 className="text-lg font-semibold">{title}</h2>
    {canCreate && <ActionForm action={saveLookupAction} className="flex gap-2">
      {(pending) => <>
        <input type="hidden" name="table" value={table} />
        <Input name="name" placeholder={`เพิ่ม${title}`} aria-label={`ชื่อ${title}ใหม่`} required maxLength={100} />
        <Button type="submit" disabled={pending}>เพิ่ม</Button>
      </>}
    </ActionForm>}
    <ul className="divide-y">
      {rows.map((row) => <li key={row.id} className="flex flex-wrap items-center gap-2 py-2">
        {canUpdate ? <ActionForm action={saveLookupAction} className="flex flex-1 gap-2">
          {(pending) => <>
            <input type="hidden" name="table" value={table} />
            <input type="hidden" name="id" value={row.id} />
            <Input name="name" defaultValue={row.name} aria-label={`ชื่อ${title}`} required maxLength={100} />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>บันทึก</Button>
          </>}
        </ActionForm> : <span className="flex-1">{row.name}</span>}
        <span className="text-xs text-muted-foreground">ใช้กับ {row.itemCount} รายการ</span>
        {!row.isActive && <Badge variant="outline">ปิดใช้งาน</Badge>}
        {canUpdate && <ActionForm action={toggleLookupAction}>
          {(pending) => <>
            <input type="hidden" name="table" value={table} />
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="active" value={String(!row.isActive)} />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>{row.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}</Button>
          </>}
        </ActionForm>}
        {canDelete && row.itemCount === 0 && <ActionForm action={deleteLookupAction}>
          {(pending) => <>
            <input type="hidden" name="table" value={table} />
            <input type="hidden" name="id" value={row.id} />
            <Button type="submit" size="sm" variant="destructive" disabled={pending} onClick={(event) => { if (!confirm(`ลบ "${row.name}" ?`)) event.preventDefault(); }}>ลบ</Button>
          </>}
        </ActionForm>}
      </li>)}
    </ul>
  </section>;
}
