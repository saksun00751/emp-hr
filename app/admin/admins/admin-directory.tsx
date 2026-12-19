"use client";

import { useMemo, useState } from "react";
import { Search, ShieldCheck, UserCheck, UserRoundX } from "lucide-react";
import type { AdminAccount } from "@/lib/admins";
import type { PermissionPreset } from "@/lib/permissions";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { AdminRow } from "./admin-row";

type StatusFilter = "all" | "active" | "inactive" | "pending";

export function AdminDirectory({ admins, presets }: { admins: AdminAccount[]; presets: PermissionPreset[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const activeCount = admins.filter((admin) => admin.is_active).length;
  const pendingCount = admins.filter((admin) => admin.must_change_password).length;
  const filtered = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase("th");
    return admins.filter((admin) => {
      const matchesQuery = !keyword || [admin.display_name, admin.username, admin.contact_phone]
        .some((value) => value?.toLocaleLowerCase("th").includes(keyword));
      const matchesStatus = status === "all" || (status === "active" && admin.is_active) ||
        (status === "inactive" && !admin.is_active) || (status === "pending" && admin.must_change_password);
      return matchesQuery && matchesStatus;
    });
  }, [admins, query, status]);

  return (
    <div className="space-y-5">
      <div className="grid gap-px overflow-hidden rounded-2xl border border-primary/15 bg-border sm:grid-cols-3">
        <Summary icon={ShieldCheck} label="ผู้ดูแลทั้งหมด" value={admins.length} />
        <Summary icon={UserCheck} label="ใช้งานอยู่" value={activeCount} />
        <Summary icon={UserRoundX} label="รอเปลี่ยนรหัสผ่าน" value={pendingCount} />
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">ค้นหาผู้ดูแลระบบ</span>
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาชื่อที่ใช้แสดง ชื่อผู้ใช้ หรือเบอร์ติดต่อ" className="h-11 bg-card pl-9" />
        </label>
        <NativeSelect aria-label="กรองตามสถานะบัญชี" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} className="bg-card">
          <NativeSelectOption value="all">ทุกสถานะ</NativeSelectOption>
          <NativeSelectOption value="active">ใช้งานอยู่</NativeSelectOption>
          <NativeSelectOption value="inactive">ปิดใช้งาน</NativeSelectOption>
          <NativeSelectOption value="pending">รอเปลี่ยนรหัสผ่าน</NativeSelectOption>
        </NativeSelect>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <p>แสดง {filtered.length} จาก {admins.length} บัญชี</p>
      </div>

      {filtered.length ? (
        <div className="admin-panel">
          <div className="hidden grid-cols-[minmax(220px,1.5fr)_minmax(160px,1fr)_110px_40px] items-center gap-4 border-b border-border bg-muted/50 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground md:grid">
            <span>ผู้ดูแลระบบ</span><span>สถานะ</span><span>สร้างเมื่อ</span><span className="sr-only">การจัดการ</span>
          </div>
          <ul className="divide-y divide-border">
            {filtered.map((admin) => <AdminRow key={admin.id} admin={admin} presets={presets} />)}
          </ul>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-primary/25 bg-card px-5 py-14 text-center">
          <p className="font-medium">ไม่พบบัญชีที่ตรงกับตัวกรอง</p>
          <p className="mt-1 text-sm text-muted-foreground">ลองเปลี่ยนคำค้นหาหรือสถานะบัญชี</p>
        </div>
      )}
    </div>
  );
}

function Summary({ icon: Icon, label, value }: { icon: typeof ShieldCheck; label: string; value: number }) {
  return <div className="flex items-center gap-3 bg-card px-5 py-4"><Icon className="size-4 text-primary" aria-hidden="true" /><div><p className="text-2xl font-semibold tabular-nums">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div></div>;
}
