"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LedgerRow } from "@/lib/fuel/depots";
import { loadRecordAction } from "./actions";
import { fmtBaht, fmtDateTime, fmtLitres, fmtMeter } from "./format";

type Details = Awaited<ReturnType<typeof loadRecordAction>>;
type Field = [label: string, value: ReactNode];

function extraFields({ receipt, issue, transfer }: Details): Field[] {
  const fields: Field[] = [];
  if (receipt) {
    fields.push(
      ["ราคาต่อลิตร", `${fmtBaht(receipt.unitPrice)} บาท`],
      ["ยอดรวม", `${fmtBaht(receipt.totalAmount)} บาท`],
      ["ผู้ขาย", receipt.supplierName],
      ["เลขที่เอกสาร", receipt.documentNo]
    );
  }
  if (issue) fields.push(["เลขไมล์", issue.odometer === null ? null : fmtMeter(issue.odometer)]);
  const record = receipt ?? issue ?? transfer;
  if (record) fields.push(["หมายเหตุ", record.note]);
  return fields;
}

/** A thumbnail; a file the browser cannot draw as an image (a PDF) falls back to a link. */
function Attachment({ url, name }: { url: string; name: string }) {
  const [isImage, setIsImage] = useState(true);
  return (
    <a href={url} target="_blank" className="text-sm underline">
      {isImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed redirect, not optimisable
        <img src={url} alt={name} className="aspect-square w-full rounded-md border object-cover" onError={() => setIsImage(false)} />
      ) : (
        "เปิดไฟล์แนบ"
      )}
    </a>
  );
}

export function ViewRecordButton({
  row,
  kindLabel,
  detail,
}: {
  row: LedgerRow;
  kindLabel: string;
  detail: string;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<Details | null>(null);

  async function openView() {
    setDetails(null);
    setOpen(true);
    const kind = row.kind === "transfer_in" || row.kind === "transfer_out" ? "transfer" : row.kind;
    setDetails(await loadRecordAction(kind, row.id));
  }

  const attachmentKind = row.kind === "receipt" || row.kind === "issue" ? row.kind : "transfer";
  const fileUrls = Array.from(
    { length: Math.min(row.fileCount, 3) },
    (_, i) => `/admin/fuel/attachment/${attachmentKind}/${row.id}?n=${i + 1}`
  );

  const fields: Field[] = [
    ["วันเวลา", fmtDateTime(row.occurredAt)],
    ["ประเภท", kindLabel],
    ["คลัง", row.depotName],
    ["รายละเอียด", detail],
    ["ลิตร", `${row.deltaLitres > 0 ? "+" : ""}${fmtLitres(row.deltaLitres)}`],
    ["คงเหลือหลังรายการ", `${fmtLitres(row.runningBalance)} ลิตร`],
    ...(row.meterBefore !== null && row.meterAfter !== null
      ? [["มิเตอร์", `${fmtMeter(row.meterBefore)} → ${fmtMeter(row.meterAfter)}`] as Field]
      : []),
    ["ผู้บันทึก", row.recordedBy],
    ["บันทึกผ่าน", row.recordedVia === "app" ? "แอป" : "หลังบ้าน"],
    ...(details ? extraFields(details) : []),
  ];

  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label="ดูข้อมูล" title="ดูข้อมูล" onClick={openView}>
        <Eye />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>ข้อมูลรายการ</DialogTitle>
          </DialogHeader>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {fields.map(([label, value]) => (
              <Fragment key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words whitespace-pre-wrap">{value || "-"}</dd>
              </Fragment>
            ))}
          </dl>
          {fileUrls.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {fileUrls.map((url, i) => (
                <Attachment key={url} url={url} name={`รูป ${i + 1}`} />
              ))}
            </div>
          )}
          {!details && <p className="text-sm text-muted-foreground">กำลังโหลดรายละเอียด...</p>}
          {details?.error && <p className="text-sm text-destructive">{details.error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
