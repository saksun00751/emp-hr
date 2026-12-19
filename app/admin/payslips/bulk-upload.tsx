"use client";

import { UploadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { PeriodRow } from "@/lib/payslips";
import { checkPayslipFile, matchPayslipFile, otherMonthInFileName } from "@/lib/payslip-send";
import { uploadPayslipFileAction } from "./actions";
import { useLeaveWarning } from "./use-leave-warning";

interface Item {
  id: string;
  file: File;
  /** "" means skip this file. */
  personId: string;
  /** Set when the file itself can never be uploaded. */
  invalid: string | null;
  state: "pending" | "uploading" | "done" | "failed";
  error?: string;
}

export function BulkUpload({
  month,
  label,
  rows,
  disabled,
  onUploaded,
}: {
  month: string;
  label: string;
  rows: PeriodRow[];
  disabled: boolean;
  onUploaded: (personId: string) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useLeaveWarning(uploading);

  // A file dropped beside the zone would otherwise replace this page with that file.
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      // The drop zone has already claimed the event when the pointer is over it.
      if (event.type === "dragover" && !event.defaultPrevented) event.dataTransfer.dropEffect = "none";
      event.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  function pick(files: FileList | null) {
    if (disabled || !files?.length) return;
    setItems(
      Array.from(files, (file, index) => {
        const matches = matchPayslipFile(file.name, rows);
        const invalid = checkPayslipFile(file.type, file.size);
        return {
          id: String(index),
          file,
          personId: !invalid && matches.length === 1 ? matches[0] : "",
          invalid,
          state: "pending" as const,
        };
      })
    );
  }

  const example = rows[0]?.employeeCode ?? "VSC-001";

  const patch = (id: string, changes: Partial<Item>) =>
    setItems((previous) => previous.map((item) => (item.id === id ? { ...item, ...changes } : item)));

  const queue = items.filter((item) => item.personId && !item.invalid && item.state !== "done");
  const chosen = items.filter((item) => item.personId && !item.invalid);
  const duplicated = new Set(chosen.filter((item) => chosen.some((other) => other !== item && other.personId === item.personId)).map((item) => item.personId));
  const done = items.filter((item) => item.state === "done").length;

  const wrongMonth = queue.filter((item) => otherMonthInFileName(item.file.name, month)).length;

  function preview(file: File) {
    const url = URL.createObjectURL(file);
    window.open(url, "_blank");
    // The new tab needs the URL while it loads; release it afterwards.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function run() {
    setUploading(true);
    for (const item of queue) {
      patch(item.id, { state: "uploading", error: undefined });
      const form = new FormData();
      form.set("personId", item.personId);
      form.set("month", month);
      form.set("file", item.file);
      let error: string | undefined;
      try {
        ({ error } = await uploadPayslipFileAction(form));
      } catch {
        error = "อัปโหลดไม่สำเร็จ กรุณาลองใหม่";
      }
      patch(item.id, error ? { state: "failed", error } : { state: "done" });
      if (!error) onUploaded(item.personId);
    }
    setUploading(false);
  }

  function note(item: Item): { text: string; className: string } {
    const muted = "text-muted-foreground";
    const bad = "text-destructive";
    const warn = "text-amber-700 dark:text-amber-400";
    if (item.invalid) return { text: item.invalid, className: bad };
    if (item.state === "done") return { text: "อัปโหลดแล้ว", className: "text-emerald-700 dark:text-emerald-400" };
    if (item.state === "uploading") return { text: "กำลังอัปโหลด...", className: muted };
    if (item.state === "failed") return { text: item.error ?? "อัปโหลดไม่สำเร็จ", className: bad };
    if (!item.personId) return { text: "ยังไม่ได้เลือกพนักงาน จะข้ามไฟล์นี้", className: warn };
    if (duplicated.has(item.personId)) return { text: "มีหลายไฟล์ของคนนี้ เลือกให้เหลือไฟล์เดียว", className: bad };
    const current = rows.find((row) => row.personId === item.personId)?.payslip;
    if (current?.sentAt) return { text: "จะแทนที่สลิปที่ส่งแล้ว สถานะจะกลับเป็นรอส่ง", className: warn };
    if (current) return { text: "จะแทนที่ไฟล์เดิม", className: warn };
    return { text: "พร้อมอัปโหลด", className: muted };
  }

  return (
    <>
      <div
        className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-6 text-center ${dragging ? "border-primary bg-primary/5" : "border-primary/25 bg-card"}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          pick(event.dataTransfer.files);
        }}
      >
        <UploadIcon className="size-6 text-primary" />
        <p className="text-sm font-medium">ลากไฟล์สลิปงวด {label} มาวางได้หลายไฟล์</p>
        <p className="text-xs text-muted-foreground">ระบบจับคู่จากรหัสพนักงานในชื่อไฟล์ · PDF ไม่เกิน 10 MB, JPG/PNG ไม่เกิน 1 MB</p>
        <Button variant="outline" disabled={disabled} onClick={() => input.current?.click()}>เลือกไฟล์</Button>
        <input
          ref={input}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png"
          className="hidden"
          onChange={(event) => {
            pick(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      <details className="admin-panel px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">ตัวอย่างการตั้งชื่อไฟล์</summary>
        <div className="mt-3 flex flex-col gap-2 text-muted-foreground">
          <p>แนะนำ: รหัสพนักงาน_ปี-เดือน เช่น <code className="font-medium text-foreground">{example}_{month}.pdf</code></p>
          <p>
            จับคู่ได้: <code>{example}.pdf</code>, <code>{example.toLowerCase().replace("-", "")}.pdf</code>, <code>สลิป{example}.jpg</code>
          </p>
          <p>
            จับคู่ไม่ได้: ชื่อที่ไม่มีรหัสเต็ม, มีแต่ชื่อพนักงาน, มีตัวอักษรอังกฤษหรือตัวเลขติดกับรหัส (<code>slip{example}.pdf</code>) หรือมีสองรหัสในชื่อเดียว
          </p>
          <p>สลิปจะเข้าเดือนที่เลือกบนหน้าจอ ({label}) ระบบไม่อ่านเดือนจากชื่อไฟล์ · หนึ่งคนหนึ่งไฟล์ต่อเดือน</p>
        </div>
      </details>

      <Dialog open={items.length > 0} onOpenChange={(open) => !open && !uploading && setItems([])}>
        <DialogContent className="sm:max-w-2xl" showCloseButton={!uploading}>
          <DialogHeader>
            <DialogTitle>ตรวจไฟล์ก่อนอัปโหลด งวด {label}</DialogTitle>
            <DialogDescription>
              {items.length} ไฟล์ · พร้อมอัปโหลด {queue.length} · อัปโหลดแล้ว {done}
              {wrongMonth > 0 && <span className="font-medium text-destructive"> · เดือนไม่ตรง {wrongMonth} ไฟล์ กรุณาตรวจก่อนอัปโหลด</span>}
            </DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto">
            {items.map((item) => {
              const { text, className } = note(item);
              const otherMonth = item.invalid || item.state === "done" ? null : otherMonthInFileName(item.file.name, month);
              return (
                <li key={item.id} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2 sm:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium" title={item.file.name}>{item.file.name}</p>
                    <p className={`text-xs ${className}`}>{text}</p>
                    {otherMonth && <p className="text-xs font-medium text-destructive">ชื่อไฟล์ระบุ {otherMonth} แต่กำลังอัปโหลดเข้างวด {label}</p>}
                    <Button size="xs" variant="link" className="px-0" onClick={() => preview(item.file)}>ดูไฟล์</Button>
                  </div>
                  <NativeSelect
                    aria-label={`พนักงานของไฟล์ ${item.file.name}`}
                    value={item.personId}
                    disabled={uploading || item.state === "done" || item.invalid !== null}
                    onChange={(event) => patch(item.id, { personId: event.target.value, state: "pending" })}
                  >
                    <NativeSelectOption value="">— ข้ามไฟล์นี้ —</NativeSelectOption>
                    {rows.map((row) => (
                      <NativeSelectOption key={row.personId} value={row.personId}>{row.employeeCode} · {row.name}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button variant="outline" disabled={uploading} onClick={() => setItems([])}>{done > 0 ? "ปิด" : "ยกเลิก"}</Button>
            <Button disabled={uploading || queue.length === 0 || duplicated.size > 0} onClick={() => void run()}>
              {uploading ? "กำลังอัปโหลด..." : `อัปโหลด ${queue.length} ไฟล์`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
