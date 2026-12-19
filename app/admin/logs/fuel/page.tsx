import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bangkokDate } from "@/lib/attendance-geo";
import { AUDIT_TABLE_LABELS, AUDIT_TABLES, listAuditLog, type AuditTable } from "@/lib/fuel/audit";
import { bangkokDayRange, defaultDayRange, isYmd } from "@/lib/fuel/dates";
import { fmtDateTime } from "@/app/admin/fuel/format";
import { fuelPageContext, NoAccess } from "@/app/admin/fuel/page-context";

export const metadata = { title: "ประวัติการแก้ไขคลังน้ำมัน" };

const ACTION_LABELS = { insert: "สร้าง", update: "แก้ไข", delete: "ลบ" } as const;

const show = (value: unknown) => (value === null || value === undefined ? "∅" : typeof value === "object" ? JSON.stringify(value) : String(value));

export default async function FuelAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, stockRead, recordsRead } = await fuelPageContext();
  const profile = await getCurrentProfile(supabase);
  const grants = profile && profile.role !== "owner" ? await getOwnGrants(supabase) : [];
  if (!canPerform(profile, "audit_logs", "read", grants)) return <NoAccess title="ประวัติการแก้ไขคลังน้ำมัน" need="audit_logs:read" />;
  // Rows are still filtered by the fuel grants (RLS), so a viewer needs one of them too.
  if (!stockRead && !recordsRead) return <NoAccess title="ประวัติการแก้ไขคลังน้ำมัน" need="fuel_stock:read หรือ fuel_records:read" />;

  const sp = await searchParams;
  const fallback = defaultDayRange(bangkokDate(new Date()));
  const from = typeof sp.from === "string" && isYmd(sp.from) ? sp.from : fallback.from;
  const to = typeof sp.to === "string" && isYmd(sp.to) ? sp.to : fallback.to;
  const table = AUDIT_TABLES.includes(sp.table as AuditTable) ? (sp.table as AuditTable) : null;
  const who = typeof sp.who === "string" ? sp.who.trim().toLowerCase() : "";

  const entries = (await listAuditLog(supabase, { ...bangkokDayRange(from, to), table })).filter(
    (e) => !who || (e.changedByName ?? "").toLowerCase().includes(who)
  );

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">Log</p>
          <h1 className="text-3xl font-semibold tracking-tight">ประวัติการแก้ไขคลังน้ำมัน</h1>
        </div>
      </div>

      <form key={`${table}|${who}|${from}|${to}`} className="admin-panel flex flex-wrap items-end gap-3 p-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="table">ประเภทข้อมูล</Label>
          <NativeSelect id="table" name="table" defaultValue={table ?? ""}>
            <NativeSelectOption value="">ทั้งหมด</NativeSelectOption>
            {AUDIT_TABLES.map((t) => (
              <NativeSelectOption key={t} value={t}>{AUDIT_TABLE_LABELS[t]}</NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="who">ผู้แก้ไข</Label>
          <Input id="who" name="who" defaultValue={who} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="from">ตั้งแต่</Label>
          <Input id="from" name="from" type="date" defaultValue={from} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="to">ถึง</Label>
          <Input id="to" name="to" type="date" defaultValue={to} />
        </div>
        <Button type="submit" variant="outline">กรอง</Button>
      </form>

      {entries.length === 0 ? (
        <p className="admin-empty">ไม่มีประวัติในช่วงนี้</p>
      ) : (
        <div className="admin-panel overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>เวลา</TableHead>
                <TableHead>ผู้แก้ไข</TableHead>
                <TableHead>ข้อมูล</TableHead>
                <TableHead>การกระทำ</TableHead>
                <TableHead>รายละเอียด (เดิม → ใหม่)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap align-top">{fmtDateTime(e.changedAt)}</TableCell>
                  <TableCell className="align-top">{e.changedByName ?? "ระบบ"}</TableCell>
                  <TableCell className="align-top">{AUDIT_TABLE_LABELS[e.tableName]}</TableCell>
                  <TableCell className="align-top">
                    <Badge variant={e.action === "delete" ? "destructive" : "secondary"}>{ACTION_LABELS[e.action]}</Badge>
                  </TableCell>
                  <TableCell>
                    <ul className="flex flex-col gap-0.5 text-xs">
                      {e.changes.map((c) => (
                        <li key={c.field}>
                          <code>{c.field}</code>: {show(c.before)} → {show(c.after)}
                        </li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
