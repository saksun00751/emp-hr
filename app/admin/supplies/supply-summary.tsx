import Link from "next/link";
import type { SupplySummary } from "@/lib/supply-catalog";

const HOT = "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100";
const DANGER = "border-red-400 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-100";

/** Three clickable counts shown on both tabs; a zero count is muted rather than hidden. */
export function SupplySummaryStrip({ summary }: { summary: SupplySummary }) {
  const chips = [
    { href: "/admin/supplies?status=pending", label: "รออนุมัติ", count: summary.pending, hot: HOT },
    { href: "/admin/supplies/stock?filter=low", label: "ใกล้หมด", count: summary.low, hot: HOT },
    { href: "/admin/supplies/stock?filter=out", label: "หมด", count: summary.out, hot: DANGER },
  ];
  return <div className="flex flex-wrap gap-2" aria-label="สรุปเบิกของ">
    {chips.map((chip) => <Link key={chip.label} href={chip.href}
      className={`rounded-lg border px-3 py-2 text-sm transition hover:bg-muted ${chip.count > 0 ? chip.hot : "text-muted-foreground"}`}>
      {chip.label} <strong className="ml-1 text-base">{chip.count}</strong>
    </Link>)}
  </div>;
}
