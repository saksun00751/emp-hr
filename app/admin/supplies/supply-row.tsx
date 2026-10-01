"use client";

import { useActionState, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SUPPLY_STATUS_LABELS, type AdminSupplyRequest, type SupplyDecision } from "@/lib/supplies";
import { decideSupplyAction, type SupplyActionState } from "./actions";
import { toast } from "sonner";

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
const initial: SupplyActionState = {};

function DecisionDialog({ request, decision }: { request: AdminSupplyRequest; decision: SupplyDecision }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(decideSupplyAction, initial);
  const approving = decision === "approved";
  useEffect(() => {
    if (state.notice) { toast.success(state.notice); queueMicrotask(() => setOpen(false)); }
    else if (state.error) toast.error(state.error);
  }, [state.notice, state.error]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger render={<Button type="button" size="sm" variant={approving ? "default" : "destructive"} />}>{approving ? "อนุมัติ" : "ไม่อนุมัติ"}</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>{approving ? "อนุมัติ" : "ไม่อนุมัติ"}คำขอเบิกของ #{request.requestNo}</DialogTitle></DialogHeader>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="requestId" value={request.id} />
        <input type="hidden" name="decision" value={decision} />
        <div className="flex flex-col gap-1">
          <Label htmlFor={`supply-note-${decision}-${request.id}`}>{approving ? "หมายเหตุ (ไม่บังคับ)" : "เหตุผลที่ไม่อนุมัติ (พนักงานจะเห็น)"}</Label>
          <Input id={`supply-note-${decision}-${request.id}`} name="note" maxLength={500} required={!approving} />
        </div>
        {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
        <Button type="submit" variant={approving ? "default" : "destructive"} disabled={pending} className="self-start">{pending ? "กำลังบันทึก..." : "ยืนยัน"}</Button>
      </form>
    </DialogContent>
  </Dialog>;
}

export function SupplyRow({ request, canDecide }: { request: AdminSupplyRequest; canDecide: boolean }) {
  return <article className="admin-panel space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="font-semibold">คำขอ #{request.requestNo} · {request.personName || "ไม่พบชื่อพนักงาน"}</p>
        <p className="text-xs text-muted-foreground">{dateTime.format(new Date(request.createdAt))}</p>
      </div>
      <Badge variant={request.status === "pending" ? "secondary" : "outline"}>{SUPPLY_STATUS_LABELS[request.status]}</Badge>
    </div>
    <ul className="space-y-1 text-sm">{request.items.map((item, index) => <li key={`${item.name}-${index}`} className="flex justify-between gap-4"><span>{item.name}</span><span className="whitespace-nowrap font-medium">{item.quantity} {item.unit}</span></li>)}</ul>
    <p className="text-sm"><span className="text-muted-foreground">เหตุผล:</span> {request.reason}</p>
    {request.decisionNote && <p className="text-sm"><span className="text-muted-foreground">หมายเหตุ:</span> {request.decisionNote}</p>}
    {canDecide && request.status === "pending" && <div className="flex flex-wrap gap-2"><DecisionDialog request={request} decision="approved" /><DecisionDialog request={request} decision="rejected" /></div>}
  </article>;
}
