"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SUPPLY_STATUS_LABELS, type AdminSupplyRequest, type SupplyDecision } from "@/lib/supplies";
import { ActionForm } from "./action-form";
import { decideSupplyAction } from "./actions";

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

function DecisionDialog({ request, decision }: { request: AdminSupplyRequest; decision: SupplyDecision }) {
  const [open, setOpen] = useState(false);
  const approving = decision === "approved";
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" size="sm" variant={approving ? "default" : "destructive"} />}>{approving ? "อนุมัติ" : "ไม่อนุมัติ"}</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{approving ? "อนุมัติ" : "ไม่อนุมัติ"}คำขอเบิกของ #{request.requestNo}</DialogTitle></DialogHeader>
      <ActionForm action={decideSupplyAction} className="flex flex-col gap-3" onDone={() => setOpen(false)}>
        {(pending) => <>
          <input type="hidden" name="requestId" value={request.id} />
          <input type="hidden" name="decision" value={decision} />
          {approving && request.lines.length > 0 && <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">ลดจำนวนที่อนุมัติได้ แต่เพิ่มไม่ได้ (ตัดสต็อกตามจำนวนที่อนุมัติ)</p>
            {request.lines.map((line) => <div key={line.itemId} className="flex items-center justify-between gap-3 text-sm">
              <Label htmlFor={`qty-${request.id}-${line.itemId}`} className="flex-1">{line.itemName} <span className="text-muted-foreground">(ขอ {line.qtyRequested}, เหลือ {line.inStock} {line.unit})</span></Label>
              <Input id={`qty-${request.id}-${line.itemId}`} name={`qty:${line.itemId}`} type="number" min={0} max={line.qtyRequested} step={1} defaultValue={line.qtyRequested} className="w-24" required />
            </div>)}
          </div>}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`supply-note-${decision}-${request.id}`}>{approving ? "หมายเหตุ (ไม่บังคับ)" : "เหตุผลที่ไม่อนุมัติ (พนักงานจะเห็น)"}</Label>
            <Input id={`supply-note-${decision}-${request.id}`} name="note" maxLength={500} required={!approving} />
          </div>
          <Button type="submit" variant={approving ? "default" : "destructive"} disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
        </>}
      </ActionForm>
    </DialogContent>
  </Dialog>;
}

export function SupplyRow({ request, canDecide }: { request: AdminSupplyRequest; canDecide: boolean }) {
  return <article className="admin-panel space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-semibold">คำขอ #{request.requestNo} · {request.personName || "ไม่พบชื่อพนักงาน"}</p>
        <p className="text-xs text-muted-foreground">{dateTime.format(new Date(request.createdAt))}{request.recordedVia === "admin" ? " · ผู้ดูแลเบิกให้" : ""}</p>
      </div>
      <Badge variant={request.status === "pending" ? "secondary" : "outline"}>{SUPPLY_STATUS_LABELS[request.status]}</Badge>
    </div>
    {request.lines.length > 0 && <ul className="space-y-1 text-sm">{request.lines.map((line) => <li key={line.itemId} className="flex justify-between gap-4">
      <span>{line.itemName}</span>
      <span className="whitespace-nowrap font-medium">
        {line.qtyApproved != null && line.qtyApproved !== line.qtyRequested ? `${line.qtyApproved} จาก ${line.qtyRequested}` : line.qtyRequested} {line.unit}
        {request.status === "pending" && <span className="ml-2 text-xs font-normal text-muted-foreground">เหลือ {line.inStock}</span>}
      </span>
    </li>)}</ul>}
    {request.items.length > 0 && <div>
      <p className="mb-1 text-xs text-muted-foreground">รายการเดิม (ข้อความอิสระ — อนุมัติแล้วไม่ตัดสต็อก)</p>
      <ul className="space-y-1 text-sm">{request.items.map((item, index) => <li key={`${item.name}-${index}`} className="flex justify-between gap-4"><span>{item.name}</span><span className="whitespace-nowrap font-medium">{item.quantity} {item.unit}</span></li>)}</ul>
    </div>}
    <p className="text-sm"><span className="text-muted-foreground">เหตุผล:</span> {request.reason}</p>
    {request.decisionNote && <p className="text-sm"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    {canDecide && request.status === "pending" && <div className="flex flex-wrap gap-2"><DecisionDialog request={request} decision="approved" /><DecisionDialog request={request} decision="rejected" /></div>}
  </article>;
}
