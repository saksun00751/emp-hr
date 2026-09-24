import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LedgerRow } from "@/lib/fuel/depots";
import { fmtDateTime, fmtLitres, fmtMeter } from "./format";
import { RecordRowActions } from "./record-buttons";

export function LedgerTable({
  rows,
  showDepot,
  showRunning,
}: {
  rows: LedgerRow[];
  showDepot: boolean;
  showRunning: boolean;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">ยังไม่มีรายการ</p>;
  return (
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
              <Badge variant={r.kind === "receipt" ? "secondary" : "outline"}>{r.kind === "receipt" ? "รับ" : "จ่าย"}</Badge>
            </TableCell>
            {showDepot && <TableCell>{r.depotName}</TableCell>}
            <TableCell>
              {r.label || "-"}
              {r.recordedVia === "app" && (
                <Badge variant="secondary" className="ml-2">
                  แอป
                </Badge>
              )}
              {r.kind === "issue" && r.meterBefore !== null && r.meterAfter !== null && (
                <div className="text-xs text-muted-foreground tabular-nums">
                  มิเตอร์ {fmtMeter(r.meterBefore)} → {fmtMeter(r.meterAfter)}
                </div>
              )}
              {r.fileCount > 0 && (
                <div className="mt-0.5 flex gap-2 text-xs">
                  {r.kind === "receipt" ? (
                    <a className="underline" href={`/admin/fuel/attachment/receipt/${r.id}`} target="_blank">
                      ไฟล์
                    </a>
                  ) : (
                    Array.from({ length: Math.min(r.fileCount, 3) }, (_, i) => (
                      <a key={i} className="underline" href={`/admin/fuel/attachment/issue/${r.id}?n=${i + 1}`} target="_blank">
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
              {(r.kind === "receipt" || r.kind === "issue") && <RecordRowActions kind={r.kind} id={r.id} />}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
