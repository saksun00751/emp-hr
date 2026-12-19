"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RESET_TARGETS, TABLE_LABELS, type ResetGroup } from "@/lib/data-reset-targets";
import { executeResetAction, previewResetAction } from "./actions";

const GROUPS: { id: ResetGroup; title: string; hint: string }[] = [
  { id: "records", title: "รายการ", hint: "ข้อมูลตั้งต้นยังอยู่" },
  { id: "setup", title: "ข้อมูลตั้งต้น", hint: "คืนเป็นค่าแบบระบบใหม่ และลบรายการที่พ่วงด้วย" },
];

type Target = (typeof RESET_TARGETS)[number];

export function ResetList() {
  const [target, setTarget] = useState<Target | null>(null);

  return (
    <>
      {GROUPS.map((group) => (
        <section key={group.id} className="rounded-xl border bg-card">
          <div className="border-b px-4 py-3">
            <h2 className="font-semibold">{group.title}</h2>
            <p className="text-xs text-muted-foreground">{group.hint}</p>
          </div>
          <ul className="divide-y">
            {RESET_TARGETS.filter((item) => item.group === group.id).map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
                <Button variant="destructive" size="sm" onClick={() => setTarget(item)}>ล้าง</Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {target && <ResetDialog key={target.key} target={target} onClose={() => setTarget(null)} />}
    </>
  );
}

function ResetDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let ignore = false;
    void previewResetAction(target.key).then((response) => {
      if (ignore) return;
      if (response.counts) setCounts(response.counts);
      else setError(response.error ?? "โหลดจำนวนข้อมูลไม่สำเร็จ");
    });
    return () => { ignore = true; };
  }, [target.key]);

  const rows = Object.entries(counts ?? {}).filter(([, n]) => n > 0).sort(([, a], [, b]) => b - a);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const response = await executeResetAction(target.key, confirmation);
      if (!response.result) {
        setError(response.error ?? "ล้างข้อมูลไม่สำเร็จ");
        return;
      }
      const { failedFiles } = response.result;
      if (failedFiles) toast.warning(`ล้าง${target.label}แล้ว แต่ลบไฟล์ไม่สำเร็จ ${failedFiles} ไฟล์`);
      else toast.success(`ล้าง${target.label}แล้ว`);
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>ล้าง{target.label}?</DialogTitle>
          <DialogDescription>{target.detail} · ลบแล้วกู้คืนไม่ได้</DialogDescription>
        </DialogHeader>

        {!counts && !error && <p className="text-sm text-muted-foreground">กำลังนับข้อมูล...</p>}
        {counts && (rows.length ? (
          <dl className="divide-y rounded-lg border text-sm">
            {rows.map(([table, n]) => (
              <div key={table} className="flex justify-between px-3 py-1.5">
                <dt>{TABLE_LABELS[table] ?? table}</dt>
                <dd className="tabular-nums">{n.toLocaleString("th-TH")}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="text-sm text-muted-foreground">ตอนนี้ไม่มีข้อมูลให้ลบ</p>)}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">พิมพ์ “{target.label}” เพื่อยืนยัน</Label>
            <Input id="reset-confirm" autoComplete="off" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>ยกเลิก</Button>
            <Button type="submit" variant="destructive" disabled={pending || !counts || confirmation.trim() !== target.label}>
              {pending ? "กำลังลบ..." : "ลบถาวร"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
