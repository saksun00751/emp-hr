"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ActionForm } from "./action-form";
import { issueSupplyAction } from "./actions";

interface Row { key: number; itemId: string; qty: string }

export function IssueDialog({ people, items }: {
  people: { id: string; name: string }[];
  items: { id: string; name: string; unitName: string; balance: number }[];
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([{ key: 0, itemId: "", qty: "1" }]);
  const [nextKey, setNextKey] = useState(1);
  const update = (key: number, patch: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  const payload = JSON.stringify(rows.filter((row) => row.itemId).map((row) => ({ item_id: row.itemId, qty: row.qty })));

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" />}>เบิกให้พนักงาน</DialogTrigger>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader><DialogTitle>เบิกของให้พนักงาน</DialogTitle></DialogHeader>
      <ActionForm action={issueSupplyAction} className="flex flex-col gap-3" onDone={() => { setOpen(false); setRows([{ key: nextKey, itemId: "", qty: "1" }]); setNextKey(nextKey + 1); }}>
        {(pending) => <>
          <input type="hidden" name="lines" value={payload} />
          <div className="flex flex-col gap-1">
            <Label htmlFor="issue-person">พนักงาน</Label>
            <NativeSelect id="issue-person" name="personId" required defaultValue="">
              <NativeSelectOption value="" disabled>เลือกพนักงาน</NativeSelectOption>
              {people.map((person) => <NativeSelectOption key={person.id} value={person.id}>{person.name}</NativeSelectOption>)}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>รายการของ</Label>
            {rows.map((row) => <div key={row.key} className="flex gap-2">
              <NativeSelect aria-label="ของ" required value={row.itemId} onChange={(event) => update(row.key, { itemId: event.target.value })}>
                <NativeSelectOption value="" disabled>เลือกของ</NativeSelectOption>
                {items.map((item) => <NativeSelectOption key={item.id} value={item.id}>{item.name} (เหลือ {item.balance} {item.unitName})</NativeSelectOption>)}
              </NativeSelect>
              <Input aria-label="จำนวน" type="number" min={1} step={1} required className="w-24" value={row.qty} onChange={(event) => update(row.key, { qty: event.target.value })} />
              {rows.length > 1 && <Button type="button" variant="outline" size="sm" onClick={() => setRows((current) => current.filter((r) => r.key !== row.key))}>ลบ</Button>}
            </div>)}
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => { setRows((current) => [...current, { key: nextKey, itemId: "", qty: "1" }]); setNextKey(nextKey + 1); }}>+ เพิ่มรายการ</Button>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="issue-reason">เหตุผล</Label>
            <Input id="issue-reason" name="reason" required maxLength={2000} />
          </div>
          <Button type="submit" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยันการเบิก"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}
