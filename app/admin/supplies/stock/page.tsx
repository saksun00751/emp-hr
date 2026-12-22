import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, listItems, listMovements } from "@/lib/supply-catalog";
import { UUID_RE } from "@/lib/supply-input";
import { SuppliesNav } from "../supplies-nav";
import { StockDialog } from "./stock-dialog";

export const metadata = { title: "คลังเบิกของ" };

const KIND_LABELS = { receipt: "รับเข้า", issue: "จ่ายออก", adjustment: "ปรับยอด" } as const;
const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

export default async function SupplyStockPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
  const { item: rawItem } = await searchParams;
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canReceive = canPerform(profile, "supplies", "create", grants);
  const canAdjust = canPerform(profile, "supplies", "update", grants);

  let items;
  try {
    items = await listItems(supabase);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">คลังเบิกของ</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูคลัง กรุณาขอสิทธิ์ supplies:read</p></div>;
    }
    throw error;
  }
  const selected = rawItem && UUID_RE.test(rawItem) ? items.find((item) => item.id === rawItem) : undefined;
  const movements = selected ? await listMovements(supabase, selected.id) : [];

  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คลังเดียวทั้งบริษัท</p>
        <h1 className="text-3xl font-semibold tracking-tight">คลังเบิกของ</h1>
        <p className="text-sm text-muted-foreground">ยอดคงเหลือคำนวณจากประวัติรับเข้า จ่ายออก และปรับยอด เพิ่มของใหม่ได้ที่แท็บตั้งค่า</p>
      </div>
    </div>
    <SuppliesNav current="/admin/supplies/stock" />
    {items.length === 0 ? <p className="admin-empty">ยังไม่มีรายการของ — เพิ่มได้ที่แท็บตั้งค่า</p> :
      <div className="space-y-2">{items.map((item) => <article key={item.id} className="admin-panel flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">{item.name} {!item.isActive && <Badge variant="outline">ปิดใช้งาน</Badge>}</p>
          <p className="text-xs text-muted-foreground">{item.categoryName} · เกณฑ์ใกล้หมด {item.lowStockThreshold} {item.unitName}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-semibold">{item.balance} <span className="text-sm font-normal text-muted-foreground">{item.unitName}</span></span>
          {item.balance <= 0 ? <Badge variant="destructive">หมด</Badge> : item.isLow ? <Badge variant="secondary">ใกล้หมด</Badge> : null}
          {canReceive && <StockDialog itemId={item.id} itemName={item.name} unitName={item.unitName} mode="receive" />}
          {canAdjust && <StockDialog itemId={item.id} itemName={item.name} unitName={item.unitName} mode="adjust" />}
          <Link href={`/admin/supplies/stock?item=${item.id}`} className="text-sm underline">ประวัติ</Link>
        </div>
      </article>)}</div>}
    {selected && <section className="admin-panel space-y-3" aria-label={`ประวัติ ${selected.name}`}>
      <h2 className="text-lg font-semibold">ประวัติ: {selected.name}</h2>
      {movements.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีการเคลื่อนไหว</p> :
        <ul className="divide-y text-sm">{movements.map((movement) => <li key={movement.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{KIND_LABELS[movement.kind]}{movement.requestNo ? ` · ใบเบิก #${movement.requestNo}` : ""}{movement.note ? ` · ${movement.note}` : ""}</span>
          <span className="text-muted-foreground">{movement.qty > 0 ? "+" : ""}{movement.qty} {selected.unitName} · {movement.createdByName ?? "-"} · {dateTime.format(new Date(movement.createdAt))}</span>
        </li>)}</ul>}
    </section>}
  </div>;
}
