import Link from "next/link";
import { cn } from "cn";

const TABS = [
  { href: "/admin/fuel", label: "ภาพรวม" },
  { href: "/admin/fuel/vehicles", label: "ประวัติรายคัน" },
  { href: "/admin/fuel/reports", label: "รายงานรายเดือน" },
  { href: "/admin/fuel/settings", label: "ตั้งค่า" },
  { href: "/admin/fuel/audit", label: "ประวัติการแก้ไข" },
] as const;

export function FuelNav({ active }: { active: (typeof TABS)[number]["href"] }) {
  return (
    <nav className="flex flex-wrap gap-2 border-b pb-3">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm",
            tab.href === active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
