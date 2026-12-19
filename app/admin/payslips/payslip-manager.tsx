"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PeriodRow } from "@/lib/payslips";
import { isFailed, isSendable, payPeriodLabel } from "@/lib/payslip-send";
import { deletePayslipAction, previewPayslipAction, sendPayslipAction, uploadPayslipFileAction } from "./actions";

type RowResult = { status: "sent" | "skipped" | "failed"; reason?: string };

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

function StatusCell({ row, sending, result }: { row: PeriodRow; sending: boolean; result?: RowResult }) {
  if (sending) return <Badge variant="outline">กำลังส่ง...</Badge>;
  if (result && result.status !== "sent") return <Badge variant="destructive" title={result.reason}>⚠ {result.reason}</Badge>;
  const payslip = row.payslip;
  if (!payslip) return <span className="text-muted-foreground">○ ยังไม่แนบ</span>;
  if (payslip.sentAt) return <Badge variant="secondary">✉ ส่งแล้ว {dateTime.format(new Date(payslip.sentAt))}</Badge>;
  if (payslip.sendError) return <Badge variant="destructive" title={payslip.sendError}>⚠ {payslip.sendError}</Badge>;
  return <Badge>✓ แนบแล้ว</Badge>;
}

export function PayslipManager({ month, rows, canEdit }: { month: string; rows: PeriodRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<"all" | "failed" | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const refresh = () => startTransition(() => router.refresh());
  const sendable = rows.filter(isSendable);
  const failed = rows.filter(isFailed);
  const label = payPeriodLabel(month);

  async function attach(personId: string, file: File | undefined) {
    if (!file) return;
    setBusyId(personId);
    const form = new FormData();
    form.set("personId", personId);
    form.set("month", month);
    form.set("file", file);
    const { error } = await uploadPayslipFileAction(form);
    setBusyId(null);
    if (error) toast.error(error);
    else {
      setResults((previous) => { const next = { ...previous }; delete next[personId]; return next; });
      refresh();
    }
  }

  async function remove(personId: string) {
    setBusyId(personId);
    const { error } = await deletePayslipAction(personId, month);
    setBusyId(null);
    if (error) toast.error(error);
    else refresh();
  }

  async function preview(personId: string) {
    // Open the tab synchronously so the popup blocker allows it, then point it at the signed URL.
    const tab = window.open("", "_blank");
    const { url, error } = await previewPayslipAction(personId, month);
    if (url && tab) tab.location.href = url;
    else {
      tab?.close();
      toast.error(error ?? "ไม่สามารถเปิดไฟล์ได้");
    }
  }

  async function runSend(targets: PeriodRow[]) {
    setRunning(true);
    let sent = 0;
    let problems = 0;
    for (const row of targets) {
      setSendingId(row.personId);
      const result = await sendPayslipAction(row.personId, month);
      setResults((previous) => ({ ...previous, [row.personId]: result }));
      if (result.status === "sent") sent += 1;
      else problems += 1;
    }
    setSendingId(null);
    setRunning(false);
    refresh();
    if (problems === 0) toast.success(`ส่งสลิปเงินเดือนแล้ว ${sent} คน`);
    else toast.warning(`ส่งสำเร็จ ${sent} คน, ไม่สำเร็จ/ข้าม ${problems} คน — ดูเหตุผลในตาราง`);
  }

  const confirmTargets = confirm === "failed" ? failed : sendable;

  return (
    <div className="flex flex-col gap-4">
      <div className="admin-panel flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="payslip-month" className="text-sm font-medium">เดือน</label>
          <Input
            id="payslip-month"
            type="month"
            value={month}
            disabled={running}
            onChange={(event) => event.target.value && router.push(`/admin/payslips?month=${event.target.value}`)}
            className="w-48"
          />
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {failed.length > 0 && (
              <Button variant="outline" disabled={running} onClick={() => setConfirm("failed")}>
                ส่งซ้ำเฉพาะที่ล้มเหลว ({failed.length})
              </Button>
            )}
            <Button disabled={running || sendable.length === 0} onClick={() => setConfirm("all")}>
              {running ? "กำลังส่ง..." : `ส่งสลิปเงินเดือน (${sendable.length} คน)`}
            </Button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="admin-empty">ไม่มีพนักงานที่ทำงานอยู่</p>
      ) : (
        <div className="admin-panel overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>รหัส</TableHead>
                <TableHead>ชื่อ</TableHead>
                <TableHead>แผนก</TableHead>
                <TableHead>LINE</TableHead>
                <TableHead>สถานะสลิป</TableHead>
                <TableHead className="text-right">ไฟล์</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.personId}>
                  <TableCell>{row.employeeCode}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>{row.departmentName ?? "-"}</TableCell>
                  <TableCell>{row.lineLinked ? (row.lineNotifyEnabled ? "เชื่อมแล้ว" : "ปิดแจ้งเตือน") : <span className="text-muted-foreground">ยังไม่เชื่อม</span>}</TableCell>
                  <TableCell>
                    <StatusCell row={row} sending={sendingId === row.personId} result={results[row.personId]} />
                    {row.payslip?.fileName && <div className="mt-1 text-xs text-muted-foreground">{row.payslip.fileName}</div>}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      {row.payslip && (
                        <Button size="sm" variant="ghost" onClick={() => preview(row.personId)}>ดู</Button>
                      )}
                      {canEdit && (
                        <>
                          <input
                            ref={(element) => { fileInputs.current[row.personId] = element; }}
                            type="file"
                            accept="application/pdf,image/jpeg,image/png"
                            className="hidden"
                            onChange={(event) => {
                              void attach(row.personId, event.target.files?.[0]);
                              event.target.value = "";
                            }}
                          />
                          <Button size="sm" variant="outline" disabled={running || busyId === row.personId} onClick={() => fileInputs.current[row.personId]?.click()}>
                            {busyId === row.personId ? "กำลังอัปโหลด..." : row.payslip ? "แทนที่ไฟล์" : "เพิ่มไฟล์"}
                          </Button>
                          {row.payslip && (
                            <Button size="sm" variant="ghost" disabled={running || busyId === row.personId} onClick={() => remove(row.personId)}>ลบ</Button>
                          )}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ส่งสลิปเงินเดือนงวด {label}</AlertDialogTitle>
            <AlertDialogDescription>
              จะส่งสลิปให้พนักงาน {confirmTargets.length} คนทาง LINE ทีละคน พนักงานที่ยังไม่เชื่อม LINE จะถูกข้ามและแสดงเหตุผลในตาราง
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const targets = confirmTargets; setConfirm(null); void runSend(targets); }}>
              ยืนยันส่ง
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
