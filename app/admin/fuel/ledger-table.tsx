import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LedgerRow } from "@/lib/fuel/depots";
import { fmtDateTime, fmtLitres, fmtMeter } from "./format";
import { RecordRowActions } from "./record-buttons";

const KIND_LABELS: Record<LedgerRow["kind"], string> = {
  receipt: "รับ",
  issue: "จ่าย",
  transfer_in: "ย้ายเข้า",
  transfer_out: "ย้ายออก",
};

function rowLabel(r: LedgerRow) {
  if (r.kind === "transfer_in") return r.label ? `จาก ${r.label}` : "-";
  if (r.kind === "transfer_out") return r.label ? `ไปที่ ${r.label}` : "-";
  return r.label || "-";
}

export function LedgerTable({
  rows,
  showDepot,
  showRunning,
}: {
  rows: LedgerRow[];
  showDepot: boolean;
  showRunning: boolean;
}) {
  if (rows.length === 0) return <p className="admin-empty">ยังไม่มีรายการ</p>;
  return (
    <div className="admin-panel overflow-x-auto p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>วันเวลา</TableHead>
            <TableHead>ประเภท</TableHead>
            {showDepot && <TableHead>คลัง</TableHead>}
            <TableHead>รายละเอียด</TableHead>
            <TableHead className="text-right">ลิตร</TableHead>
            {showRunning && <TableHead className="text-right">คงเหลือ</TableHead>}
            <TableHead>ผู้บันทึก</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.kind}-${r.id}`}>
              <TableCell className="whitespace-nowrap">{fmtDateTime(r.occurredAt)}</TableCell>
              <TableCell>
                <Badge variant={r.kind === "receipt" ? "secondary" : "outline"}>{KIND_LABELS[r.kind]}</Badge>
              </TableCell>
              {showDepot && <TableCell>{r.depotName}</TableCell>}
              <TableCell>
                {rowLabel(r)}
                {r.recordedVia === "app" && (
                  <Badge variant="secondary" className="ml-2">
                    แอป
                  </Badge>
                )}
                {r.kind !== "receipt" && r.meterBefore !== null && r.meterAfter !== null && (
                  <div className="text-xs text-muted-foreground tabular-nums">
                    มิเตอร์ {fmtMeter(r.meterBefore)} → {fmtMeter(r.meterAfter)}
                  </div>
                )}
                {r.fileCount > 0 && (
                  <div className="mt-0.5 flex gap-2 text-xs">
                    {r.kind === "receipt" && r.fileCount === 1 && r.recordedVia !== "app" ? (
                      <a className="underline" href={`/admin/fuel/attachment/receipt/${r.id}`} target="_blank">
                        ไฟล์
                      </a>
                    ) : (
                      Array.from({ length: Math.min(r.fileCount, 3) }, (_, i) => (
                        <a key={i} className="underline" href={`/admin/fuel/attachment/${r.kind === "receipt" || r.kind === "issue" ? r.kind : "transfer"}/${r.id}?n=${i + 1}`} target="_blank">
                          รูป {i + 1}
                        </a>
                      ))
                    )}
                  </div>
                )}
              </TableCell>
              <TableCell className={`text-right tabular-nums ${r.deltaLitres < 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                {r.deltaLitres > 0 ? "+" : ""}
                {fmtLitres(r.deltaLitres)}
              </TableCell>
              {showRunning && <TableCell className="text-right tabular-nums">{fmtLitres(r.runningBalance)}</TableCell>}
              <TableCell>{r.recordedBy ?? "-"}</TableCell>
              <TableCell>
                <RecordRowActions kind={r.kind === "transfer_in" || r.kind === "transfer_out" ? "transfer" : r.kind} id={r.id} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
