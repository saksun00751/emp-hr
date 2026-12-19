"use client";

import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PeriodRow } from "@/lib/payslips";
import { isFailed, isSendable, payPeriodLabel, payslipBucket, shiftMonth, type PayslipBucket } from "@/lib/payslip-send";
import { deletePayslipAction, previewPayslipAction, sendPayslipAction, uploadPayslipFileAction } from "./actions";
import { BulkUpload } from "./bulk-upload";
import { useLeaveWarning } from "./use-leave-warning";

type RowResult = { status: "sent" | "skipped" | "failed"; reason?: string };

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

const BUCKETS: { key: PayslipBucket; label: string; badge: string }[] = [
  { key: "missing", label: "ยังไม่แนบ", badge: "border-border text-muted-foreground" },
  { key: "waiting", label: "รอส่ง", badge: "border-transparent bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  { key: "sent", label: "ส่งแล้ว", badge: "border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  { key: "failed", label: "ล้มเหลว", badge: "border-transparent bg-destructive/10 text-destructive" },
];

function StatusCell({ row, sending, result }: { row: PeriodRow; sending: boolean; result?: RowResult }) {
  if (sending) return <Badge variant="outline">กำลังส่ง...</Badge>;
  const problem = result && result.status !== "sent" ? result.reason : row.payslip?.sendError;
  const bucket = BUCKETS.find((item) => item.key === (problem ? "failed" : payslipBucket(row)))!;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant="outline" className={bucket.badge}>{bucket.label}</Badge>
      {problem && <span className="text-xs whitespace-normal text-destructive">{problem}</span>}
      {!problem && row.payslip?.sentAt && <span className="text-xs text-muted-foreground">{dateTime.format(new Date(row.payslip.sentAt))}</span>}
    </div>
  );
}

function lineLabel(row: PeriodRow) {
  if (!row.lineLinked) return "ยังไม่เชื่อม LINE";
  return row.lineNotifyEnabled ? "เชื่อม LINE แล้ว" : "ปิดแจ้งเตือน LINE";
}

export function PayslipManager({ month, rows, canEdit }: { month: string; rows: PeriodRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<"all" | "failed" | PeriodRow | null>(null);
  const [filter, setFilter] = useState<PayslipBucket | "all">("all");
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [removing, setRemoving] = useState<PeriodRow | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileTarget = useRef("");
  useLeaveWarning(running || busyId !== null);

  const refresh = () => startTransition(() => router.refresh());
  const sendable = rows.filter(isSendable);
  const failed = rows.filter(isFailed);
  const label = payPeriodLabel(month);
  const count = (key: PayslipBucket) => rows.filter((row) => payslipBucket(row) === key).length;
  const sentCount = count("sent");
  const departments = [...new Set(rows.flatMap((row) => row.departmentName ?? []))].sort((a, b) => a.localeCompare(b, "th"));
  const needle = query.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (filter === "all" || payslipBucket(row) === filter) &&
      (!department || row.departmentName === department) &&
      (!needle || `${row.employeeCode} ${row.name}`.toLowerCase().includes(needle))
  );
  const goTo = (value: string) => router.push(`/admin/payslips?month=${value}`);

  function uploaded(personId: string) {
    setResults((previous) => { const next = { ...previous }; delete next[personId]; return next; });
    refresh();
  }

  function chooseFile(personId: string) {
    fileTarget.current = personId;
    fileInput.current?.click();
  }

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
    else uploaded(personId);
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

  const single = typeof confirm === "object" ? confirm : null;
  const confirmTargets = single ? [single] : confirm === "failed" ? failed : sendable;

  function rowActions(row: PeriodRow) {
    const busy = running || busyId === row.personId;
    const reachable = row.lineLinked && row.lineNotifyEnabled;
    const sent = Boolean(row.payslip?.sentAt);
    return (
      <div className="flex items-center justify-end gap-2">
        {row.payslip ? (
          <Button size="sm" variant="ghost" onClick={() => preview(row.personId)}>ดู</Button>
        ) : (
          canEdit && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => chooseFile(row.personId)}>
              {busyId === row.personId ? "กำลังอัปโหลด..." : "เพิ่มไฟล์"}
            </Button>
          )
        )}
        {canEdit && row.payslip && !sent && (
          <Button size="sm" disabled={busy || !reachable} title={reachable ? undefined : lineLabel(row)} onClick={() => setConfirm(row)}>
            ส่ง
          </Button>
        )}
        {canEdit && row.payslip && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`จัดการสลิปของ ${row.name}`} />}>
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
              {sent && (
                <DropdownMenuItem disabled={!reachable} onClick={() => setConfirm(row)}>ส่งอีกครั้ง</DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => chooseFile(row.personId)}>แทนที่ไฟล์</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setRemoving(row)}>ลบสลิป</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    );
  }

  const status = (row: PeriodRow) => <StatusCell row={row} sending={sendingId === row.personId} result={results[row.personId]} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button size="icon" variant="outline" aria-label="เดือนก่อนหน้า" disabled={running} onClick={() => goTo(shiftMonth(month, -1))}>
            <ChevronLeftIcon />
          </Button>
          <Input
            type="month"
            aria-label="เดือน"
            value={month}
            disabled={running}
            onChange={(event) => event.target.value && goTo(event.target.value)}
            className="w-44"
          />
          <Button size="icon" variant="outline" aria-label="เดือนถัดไป" disabled={running} onClick={() => goTo(shiftMonth(month, 1))}>
            <ChevronRightIcon />
          </Button>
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[{ key: "all" as const, label: "ทั้งหมด" }, ...BUCKETS].map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={filter === item.key}
            onClick={() => setFilter(item.key)}
            className={`admin-panel flex flex-col gap-1 p-4 text-left hover:bg-muted ${filter === item.key ? "ring-2 ring-primary" : ""}`}
          >
            <span className="text-xs text-muted-foreground">{item.label}</span>
            <span className="text-2xl font-semibold tabular-nums">{item.key === "all" ? rows.length : count(item.key)}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">ส่งแล้ว {sentCount} จาก {rows.length} คน</p>
        <Progress value={rows.length ? (sentCount / rows.length) * 100 : 0} aria-label="ความคืบหน้าการส่งสลิป" className="[&_[data-slot=progress-track]]:h-2 [&_[data-slot=progress-track]]:bg-primary/15" />
      </div>

      {canEdit && rows.length > 0 && <BulkUpload month={month} label={label} rows={rows} disabled={running} onUploaded={uploaded} />}

      <div className="flex flex-wrap gap-2">
        <div className="w-full sm:w-72">
          <Input type="search" aria-label="ค้นหาพนักงาน" placeholder="ค้นชื่อหรือรหัสพนักงาน" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <div className="w-full sm:w-56">
          <NativeSelect aria-label="แผนก" value={department} onChange={(event) => setDepartment(event.target.value)}>
            <NativeSelectOption value="">ทุกแผนก</NativeSelectOption>
            {departments.map((name) => (
              <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(event) => {
          void attach(fileTarget.current, event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {visible.length === 0 ? (
        <p className="admin-empty">{rows.length === 0 ? "ไม่มีพนักงานที่ทำงานอยู่" : "ไม่พบพนักงานตามตัวกรอง"}</p>
      ) : (
        <>
          <div className="admin-panel hidden overflow-x-auto p-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>พนักงาน</TableHead>
                  <TableHead>LINE</TableHead>
                  <TableHead>สถานะสลิป</TableHead>
                  <TableHead>ไฟล์</TableHead>
                  <TableHead className="sr-only">จัดการ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((row) => (
                  <TableRow key={row.personId}>
                    <TableCell>
                      <div className="font-medium">{row.name}</div>
                      <div className="text-xs text-muted-foreground">{row.employeeCode} · {row.departmentName ?? "ไม่ระบุแผนก"}</div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{lineLabel(row)}</TableCell>
                    <TableCell>{status(row)}</TableCell>
                    <TableCell className="max-w-56 truncate text-sm text-muted-foreground" title={row.payslip?.fileName ?? undefined}>
                      {row.payslip?.fileName ?? "—"}
                    </TableCell>
                    <TableCell>{rowActions(row)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <ul className="flex flex-col gap-3 md:hidden">
            {visible.map((row) => (
              <li key={row.personId} className="admin-panel flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{row.name}</p>
                    <p className="text-xs text-muted-foreground">{row.employeeCode} · {row.departmentName ?? "ไม่ระบุแผนก"}</p>
                    <p className="text-xs text-muted-foreground">{lineLabel(row)}</p>
                  </div>
                  {status(row)}
                </div>
                {row.payslip?.fileName && <p className="truncate text-xs text-muted-foreground">{row.payslip.fileName}</p>}
                {rowActions(row)}
              </li>
            ))}
          </ul>
        </>
      )}

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ลบสลิปเงินเดือนงวด {label}</AlertDialogTitle>
            <AlertDialogDescription>ลบไฟล์สลิปของ {removing?.name} ออกจากระบบ การลบนี้ย้อนกลับไม่ได้</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const target = removing; setRemoving(null); if (target) void remove(target.personId); }}>
              ลบ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{single?.payslip?.sentAt ? "ส่งสลิปอีกครั้ง" : "ส่งสลิปเงินเดือน"}งวด {label}</AlertDialogTitle>
            <AlertDialogDescription>
              {single
                ? `จะส่งสลิปให้ ${single.name} (${single.employeeCode}) ทาง LINE${single.payslip?.sentAt ? " ซ้ำอีกครั้ง" : ""}`
                : `จะส่งสลิปให้พนักงาน ${confirmTargets.length} คนทาง LINE ทีละคน พนักงานที่ยังไม่เชื่อม LINE จะถูกข้ามและแสดงเหตุผลในตาราง`}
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
