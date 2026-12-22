"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SUPPLY_STATUS_LABELS, type AdminSupplyRequest } from "@/lib/supplies";
import { ActionForm } from "./action-form";
import { decideSupplyAction } from "./actions";

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

/** One click approves exactly what was requested and deducts stock at once. */
function ApproveButton({ request, disabled }: { request: AdminSupplyRequest; disabled: boolean }) {
  return <ActionForm action={decideSupplyAction} className="inline-flex flex-col gap-1">
    {(pending) => <>
      <input type="hidden" name="requestId" value={request.id} />
      <input type="hidden" name="decision" value="approved" />
      <Button type="submit" size="sm" disabled={disabled || pending}>{pending ? "กำลังอนุมัติ..." : "อนุมัติ"}</Button>
    </>}
  </ActionForm>;
}

/** Inline editor: lower the approved quantities (never above what is requested or in stock). */
function EditQuantities({ request, onClose }: { request: AdminSupplyRequest; onClose: () => void }) {
  return <ActionForm action={decideSupplyAction} className="flex flex-col gap-2 rounded-md border p-3" onDone={onClose}>
    {(pending) => <>
      <input type="hidden" name="requestId" value={request.id} />
      <input type="hidden" name="decision" value="approved" />
      <p className="text-sm text-muted-foreground">ลดจำนวนที่อนุมัติได้ แต่เพิ่มเกินที่ขอหรือเกินที่เหลือไม่ได้</p>
      {request.lines.map((line) => {
        const max = Math.min(line.qtyRequested, Math.max(line.inStock, 0));
        return <div key={line.itemId} className="flex items-center justify-between gap-3 text-sm">
          <Label htmlFor={`qty-${request.id}-${line.itemId}`} className="flex-1">
            {line.itemName} <span className="text-muted-foreground">(ขอ {line.qtyRequested}, เหลือ {line.inStock} {line.unit})</span>
          </Label>
          <Input id={`qty-${request.id}-${line.itemId}`} name={`qty:${line.itemId}`} type="number" min={0} max={max} step={1} defaultValue={max} className="w-24" required />
        </div>;
      })}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "กำลังบันทึก..." : "อนุมัติตามนี้"}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>ยกเลิก</Button>
      </div>
    </>}
  </ActionForm>;
}

function RejectDialog({ request }: { request: AdminSupplyRequest }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" size="sm" variant="destructive" />}>ไม่อนุมัติ</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>ไม่อนุมัติคำขอเบิกของ #{request.requestNo}</DialogTitle></DialogHeader>
      <ActionForm action={decideSupplyAction} className="flex flex-col gap-3" onDone={() => setOpen(false)}>
        {(pending) => <>
          <input type="hidden" name="requestId" value={request.id} />
          <input type="hidden" name="decision" value="rejected" />
          <div className="flex flex-col gap-1">
            <Label htmlFor={`supply-note-rejected-${request.id}`}>เหตุผลที่ไม่อนุมัติ (พนักงานจะเห็น)</Label>
            <Input id={`supply-note-rejected-${request.id}`} name="note" maxLength={500} required />
          </div>
          <Button type="submit" variant="destructive" disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}

export function SupplyRow({ request, canDecide }: { request: AdminSupplyRequest; canDecide: boolean }) {
  const [editing, setEditing] = useState(false);
  const pendingNow = request.status === "pending";
  const shortLine = pendingNow ? request.lines.find((line) => line.qtyRequested > line.inStock) : undefined;
  return <article className="admin-panel space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-semibold">คำขอ #{request.requestNo} · {request.personName || "ไม่พบชื่อพนักงาน"}</p>
        <p className="text-xs text-muted-foreground">{dateTime.format(new Date(request.createdAt))}{request.recordedVia === "admin" ? " · ผู้ดูแลเบิกให้" : ""}</p>
      </div>
      <Badge variant={pendingNow ? "secondary" : "outline"}>{SUPPLY_STATUS_LABELS[request.status]}</Badge>
    </div>
    {request.lines.length > 0 && <ul className="space-y-1 text-sm">{request.lines.map((line) => {
      const isShort = pendingNow && line.qtyRequested > line.inStock;
      return <li key={line.itemId} className={`flex justify-between gap-4 ${isShort ? "font-medium text-destructive" : ""}`}>
        <span>{line.itemName}</span>
        <span className="whitespace-nowrap">
          {line.qtyApproved != null && line.qtyApproved !== line.qtyRequested ? `${line.qtyApproved} จาก ${line.qtyRequested}` : line.qtyRequested} {line.unit}
          {pendingNow && <span className="ml-2 text-xs font-normal">{isShort ? `ของไม่พอ เหลือ ${line.inStock}` : `เหลือ ${line.inStock}`}</span>}
        </span>
      </li>;
    })}</ul>}
    {request.items.length > 0 && <div>
      <p className="mb-1 text-xs text-muted-foreground">รายการเดิม (ข้อความอิสระ — อนุมัติแล้วไม่ตัดสต็อก)</p>
      <ul className="space-y-1 text-sm">{request.items.map((item, index) => <li key={`${item.name}-${index}`} className="flex justify-between gap-4"><span>{item.name}</span><span className="whitespace-nowrap font-medium">{item.quantity} {item.unit}</span></li>)}</ul>
    </div>}
    <p className="text-sm"><span className="text-muted-foreground">เหตุผล:</span> {request.reason}</p>
    {request.decisionNote && <p className="text-sm"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    {canDecide && pendingNow && (editing
      ? <EditQuantities request={request} onClose={() => setEditing(false)} />
      : <div className="flex flex-wrap items-center gap-2">
          <ApproveButton request={request} disabled={!!shortLine} />
          {request.lines.length > 0 && <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>แก้จำนวน</Button>}
          <RejectDialog request={request} />
          {shortLine && <Link href={`/admin/supplies/stock?item=${shortLine.itemId}`} className="text-sm underline">ของไม่พอ — ไปรับเข้า {shortLine.itemName}</Link>}
        </div>)}
  </article>;
}
