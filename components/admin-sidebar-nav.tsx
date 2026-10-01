"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import {
  Building2,
  ChartNoAxesCombined,
  ChevronDown,
  Gauge,
  Settings,
  UserRound,
  UsersRound,
  WalletCards,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type AdminNavIcon =
  | "dashboard"
  | "people"
  | "organization"
  | "operations"
  | "finance"
  | "reports"
  | "settings"
  | "profile";

export interface AdminNavLink {
  type: "link";
  href: string;
  label: string;
  description?: string;
  icon?: AdminNavIcon;
}

export interface AdminNavGroup {
  type: "group";
  id: string;
  label: string;
  icon: AdminNavIcon;
  children: AdminNavLink[];
}

export type AdminNavItem = AdminNavLink | AdminNavGroup;

const ICONS: Record<AdminNavIcon, LucideIcon> = {
  dashboard: Gauge,
  people: UsersRound,
  organization: Building2,
  operations: Wrench,
  finance: WalletCards,
  reports: ChartNoAxesCombined,
  settings: Settings,
  profile: UserRound,
};

function matchesPath(pathname: string, href: string) {
  return href === "/admin"
    ? pathname === "/admin"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function NavIcon({ icon }: { icon: AdminNavIcon }) {
  const Icon = ICONS[icon];
  return (
    <Icon className="size-[18px] shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" />
  );
}

export function AdminSidebarNav({
  items,
  onNavigate,
}: {
  items: AdminNavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const links = items.flatMap((item) => item.type === "group" ? item.children : [item]);
  const activeHref = links
    .filter((link) => matchesPath(pathname, link.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="flex flex-col gap-0.5 overflow-x-hidden" aria-label="เมนูผู้ดูแลระบบ">
      {items.map((item) => {
        if (item.type === "group") {
          const groupActive = item.children.some((child) => child.href === activeHref);
          const isOpen = expanded[item.id] ?? groupActive;
          const submenuId = `admin-nav-${item.id}`;

          return (
            <div key={item.id}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={submenuId}
                onClick={() => setExpanded((current) => ({ ...current, [item.id]: !isOpen }))}
                className={`group flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  groupActive ? "font-medium text-primary" : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
                }`}
              >
                <NavIcon icon={item.icon} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <ChevronDown className={`size-4 shrink-0 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`} />
              </button>
              <div id={submenuId} hidden={!isOpen} className="ml-5 border-l border-border pl-3">
                {item.children.map((child) => {
                  const active = child.href === activeHref;
                  return (
                    <Link
                      key={child.href}
                      href={child.href}
                      aria-current={active ? "page" : undefined}
                      title={child.description}
                      onClick={onNavigate}
                      className={`flex min-h-10 items-center rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                        active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
                      }`}
                    >
                      <span className="truncate">{child.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        }
        const active = item.href === activeHref;

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            title={item.description}
            onClick={onNavigate}
            className={`group flex min-h-10 min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              active
                ? "bg-primary/10 font-medium text-primary"
                : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
            }`}
          >
            <NavIcon icon={item.icon ?? "dashboard"} />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {active && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-primary" />}
          </Link>
        );
      })}
    </nav>
  );
}
