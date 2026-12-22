import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, getSupplySummary, listItems, listLookup, listMovements } from "@/lib/supply-catalog";
import { UUID_RE } from "@/lib/supply-input";
import { SuppliesNav } from "../supplies-nav";
import { SupplySummaryStrip } from "../supply-summary";
import { AddItemDialog } from "./add-item-dialog";
import { HistorySheet } from "./history-sheet";
import { LookupsDialog } from "./lookups-dialog";
import { StockList } from "./stock-list";
import { GuideButton } from "@/app/admin/_components/guide-button";

export const metadata = { title: "คลังเบิกของ" };

const KIND_LABELS = { receipt: "รับเข้า", issue: "จ่ายออก", adjustment: "ปรับยอด" } as const;
const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });
const FILTER_LABELS = { low: "เฉพาะใกล้หมด", out: "เฉพาะที่หมด" } as const;

export default async function SupplyStockPage({ searchParams }: { searchParams: Promise<{ item?: string; filter?: string }> }) {
  const { item: rawItem, filter: rawFilter } = await searchParams;
  const filter = rawFilter === "low" || rawFilter === "out" ? rawFilter : undefined;
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canCreate = canPerform(profile, "supplies", "create", grants);
  const canUpdate = canPerform(profile, "supplies", "update", grants);
  const canDelete = canPerform(profile, "supplies", "delete", grants);

  let items, summary, categories, units;
  try {
    [items, summary, categories, units] = await Promise.all([
      listItems(supabase, { filter }), getSupplySummary(supabase),
      listLookup(supabase, "supply_categories"), listLookup(supabase, "supply_units"),
    ]);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return <div className="admin-page"><h1 className="text-3xl font-semibold">คลังเบิกของ</h1><p>บัญชีนี้ไม่มีสิทธิ์ดูคลัง กรุณาขอสิทธิ์ supplies:read</p></div>;
    }
    throw error;
  }

  // The history panel must work even when the item is hidden by the filter.
  const everyItem = filter ? await listItems(supabase) : items;
  const selected = rawItem && UUID_RE.test(rawItem) ? everyItem.find((item) => item.id === rawItem) : undefined;
  const movements = selected ? await listMovements(supabase, selected.id) : [];
  const closeHref = filter ? `/admin/supplies/stock?filter=${filter}` : "/admin/supplies/stock";

  return <div className="admin-page">
    <div className="admin-page-header">
      <div className="flex flex-col gap-2">
        <p className="admin-eyebrow">คลังเดียวทั้งบริษัท</p>
        <h1 className="text-3xl font-semibold tracking-tight">คลังเบิกของ</h1>
        <p className="text-sm text-muted-foreground">ยอดคงเหลือคำนวณจากประวัติรับเข้า จ่ายออก และปรับยอด</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <LookupsDialog categories={categories} units={units} canCreate={canCreate} canUpdate={canUpdate} canDelete={canDelete} />
        {canCreate && <AddItemDialog categories={categories.filter((c) => c.isActive)} units={units.filter((u) => u.isActive)} />}
      </div>
      <GuideButton guide="supplyStock" />
    </div>
    <SuppliesNav current="/admin/supplies/stock" />
    <SupplySummaryStrip summary={summary} />
    {filter && <div><Link href="/admin/supplies/stock" className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm hover:bg-muted">{FILTER_LABELS[filter]} ✕</Link></div>}
    {items.length === 0 && !filter
      ? <div className="admin-empty space-y-3 text-center">
          <p>ยังไม่มีของในคลัง</p>
          {canCreate && <AddItemDialog categories={categories.filter((c) => c.isActive)} units={units.filter((u) => u.isActive)} label="เพิ่มของชิ้นแรก" />}
        </div>
      : <StockList items={items} categories={categories} units={units} canReceive={canCreate} canUpdate={canUpdate} canDelete={canDelete} />}
    {selected && <HistorySheet title={`ประวัติ: ${selected.name}`} closeHref={closeHref}>
      {movements.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีการเคลื่อนไหว</p> :
        <ul className="divide-y text-sm">{movements.map((movement) => <li key={movement.id} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{KIND_LABELS[movement.kind]}{movement.requestNo ? ` · ใบเบิก #${movement.requestNo}` : ""}{movement.note ? ` · ${movement.note}` : ""}</span>
          <span className="text-muted-foreground">{movement.qty > 0 ? "+" : ""}{movement.qty} {selected.unitName} · {movement.createdByName ?? "-"} · {dateTime.format(new Date(movement.createdAt))}</span>
        </li>)}</ul>}
    </HistorySheet>}
  </div>;
}
