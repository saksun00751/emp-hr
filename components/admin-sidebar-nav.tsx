"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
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
  description?: string;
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
  const links = items.flatMap((item) =>
    item.type === "group" ? item.children : [item]
  );
  const activeHref = links
    .filter((link) => matchesPath(pathname, link.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const handleNavigate = () => {
    setExpanded({});
    onNavigate?.();
  };

  return (
    <nav className="flex flex-col gap-1 overflow-x-hidden" aria-label="เมนูผู้ดูแลระบบ">
      {items.map((item) => {
        if (item.type === "link") {
          const active = item.href === activeHref;
          const icon = item.icon ?? "dashboard";

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={handleNavigate}
              className={`group flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-200 ${
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
              }`}
            >
              <NavIcon icon={icon} />
              <span className="min-w-0">
                <span className="block truncate">{item.label}</span>
                {item.description && (
                  <span
                    className={`block truncate text-[11px] font-normal ${
                      active
                        ? "text-primary-foreground/75"
                        : "text-muted-foreground/70 group-hover:text-secondary-foreground/70"
                    }`}
                  >
                    {item.description}
                  </span>
                )}
              </span>
            </Link>
          );
        }

        const groupActive = item.children.some((child) => child.href === activeHref);
        const isOpen = expanded[item.id] ?? groupActive;
        const submenuId = `admin-nav-${item.id}`;

        return (
          <div key={item.id}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={submenuId}
              onClick={() =>
                setExpanded((current) => ({ ...current, [item.id]: !isOpen }))
              }
              className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                groupActive
                  ? "bg-primary/[0.07] font-medium text-primary"
                  : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
              }`}
            >
              <NavIcon icon={item.icon} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.label}</span>
                {item.description && (
                  <span className="block truncate text-[11px] font-normal text-muted-foreground/70">
                    {item.description}
                  </span>
                )}
              </span>
              <ChevronDown
                className={`size-4 shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
              />
            </button>

            <div
              id={submenuId}
              inert={!isOpen}
              aria-hidden={!isOpen}
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              }`}
            >
              <div className="overflow-hidden">
                <div className="ml-5 border-l border-primary/15 pb-2 pl-3 pt-1">
                  {item.children.map((child) => {
                    const active = child.href === activeHref;
                    return (
                      <Link
                        key={child.href}
                        href={child.href}
                        aria-current={active ? "page" : undefined}
                        onClick={handleNavigate}
                        className={`group relative flex min-w-0 items-center rounded-lg py-2 pl-3 pr-2 text-sm transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
                        }`}
                      >
                        <span
                          className={`absolute -left-[17px] size-2 rounded-full border-2 ${
                            active
                              ? "border-primary bg-primary-foreground"
                              : "border-background bg-border group-hover:bg-primary/60"
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate">{child.label}</span>
                          {child.description && (
                            <span
                              className={`block truncate text-[11px] font-normal ${
                                active
                                  ? "text-primary-foreground/75"
                                  : "text-muted-foreground/65"
                              }`}
                            >
                              {child.description}
                            </span>
                          )}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
