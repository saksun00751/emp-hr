import Link from "next/link";

const TABS = [
  { href: "/admin/supplies", label: "ใบเบิก" },
  { href: "/admin/supplies/stock", label: "คลัง" },
  { href: "/admin/supplies/settings", label: "ตั้งค่า" },
];

export function SuppliesNav({ current }: { current: string }) {
  return <nav className="flex flex-wrap gap-2" aria-label="เมนูเบิกของ">
    {TABS.map((tab) => <Link key={tab.href} href={tab.href}
      className={`rounded-full border px-3 py-1 text-sm transition ${current === tab.href ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{tab.label}</Link>)}
  </nav>;
}
