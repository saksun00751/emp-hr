"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { RequestBadge, useRequestCounts } from "@/components/admin-request-alerts";
import {
  Building2,
  KeyRound,
  History,
  Tags,
  CalendarDays,
  Clock3,
  FileText,
  ClipboardList,
  MapPin,
  Car,
  Fuel,
  Database,
  Package,
  ShieldCheck,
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
  | "password"
  | "history"
  | "categories"
  | "leave"
  | "attendance"
  | "payslips"
  | "requests"
  | "worksites"
  | "assets"
  | "fuel"
  | "depot"
  | "supplies"
  | "administration"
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
  href?: string;
  label: string;
  icon: AdminNavIcon;
  children: AdminNavLink[];
}

export type AdminNavItem = AdminNavLink | AdminNavGroup;

const ICONS: Record<AdminNavIcon, LucideIcon> = {
  password: KeyRound,
  history: History,
  categories: Tags,
  leave: CalendarDays,
  attendance: Clock3,
  payslips: FileText,
  requests: ClipboardList,
  worksites: MapPin,
  assets: Car,
  fuel: Fuel,
  depot: Database,
  supplies: Package,
  administration: ShieldCheck,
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

// Filled silhouettes use cutouts so details stay legible in both themes.
const SOLID_PATHS: Record<AdminNavIcon, string> = {
  dashboard: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm-1 3h2v3h-2Zm-6 6h3v2H5Zm11 0h3v2h-3Zm-3.3-.7 3-3 1.4 1.4-3 3a2 2 0 1 1-1.4-1.4Z",
  people: "M9 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 1a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM2 20v-3a7 7 0 0 1 14 0v3Zm15 0v-3a9 9 0 0 0-1.4-4.8A5 5 0 0 1 22 17v3Z",
  organization: "M3 2h12v20H3Zm3 3v3h2V5Zm5 0v3h2V5ZM6 11v3h2v-3Zm5 0v3h2v-3ZM8 17v5h3v-5Zm9-9h4v14h-4Zm1 3v3h2v-3Z",
  worksites: "M12 2a8 8 0 0 0-8 8c0 6 8 12 8 12s8-6 8-12a8 8 0 0 0-8-8Zm0 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z",
  attendance: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 4h2v5.5l4 2-1 2-5-3Z",
  payslips: "M5 2h9l5 5v15H5Zm9 1v5h4ZM8 11v2h8v-2Zm0 4v2h8v-2Z",
  requests: "M9 2h6v4H9ZM5 4h2v4h10V4h2v18H5Zm3 7v2h8v-2Zm0 5v2h8v-2Z",
  leave: "M5 2h2v3h10V2h2v3h3v17H2V5h3Zm-1 7v11h16V9Zm3 3h3v3H7Zm7 0h3v3h-3Z",
  assets: "M6 3h12l3 7v9h-2v3h-3v-3H8v3H5v-3H3v-9Zm1.3 2L5 10h14l-2.3-5ZM6 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  fuel: "M3 2h11v18h2v2H1v-2h2Zm2 3v6h7V5Zm11-2 6 6v9a3 3 0 0 1-6 0v-5h-1v-2h3v7a1 1 0 0 0 2 0v-6h-3V7l-2-2Z",
  depot: "M12 2C7 2 3 3.6 3 5.5v13C3 20.4 7 22 12 22s9-1.6 9-3.5v-13C21 3.6 17 2 12 2Zm0 2c3.9 0 7 .9 7 1.5S15.9 7 12 7 5 6.1 5 5.5 8.1 4 12 4ZM5 9c1.6 1 4.1 1.5 7 1.5S17.400 10 19 9v3c0 .6-3.100 1.500-7 1.500S5 12.600 5 12Zm0 6c1.600 1 4.100 1.500 7 1.500s5.400-.500 7-1.500v3.500c0 .6-3.100 1.500-7 1.500s-7-.9-7-1.500Z",
  supplies: "M12 2 2 7l10 5 10-5Zm-10 7 9 4.5V22l-9-4.5Zm11 4.5L22 9v8.5L13 22Z",
  operations: "M21 3a7 7 0 0 1-8.5 9.5L5 20a3 3 0 0 1-4-4l7.5-7.5A7 7 0 0 1 18 0l-5 5 1 4 4 1Z",
  finance: "M3 3h17v3H5v2h17v13H3Zm13 8v7h6v-7Zm2 2h2v3h-2Z",
  reports: "M2 3h2v17h18v2H2Zm5 9h3v6H7Zm5-5h3v11h-3Zm5-5h3v16h-3Z",
  administration: "M12 1 22 5v7c0 6-10 11-10 11S2 18 2 12V5Zm-5 10-1.5 1.5L10 17l8-8-1.5-1.5L10 14Z",
  settings: "M9 2h6l1 3 3 1 3 5-2 2v3l-3 4-3-1-2 3H8l-1-3-3-1-2-5 2-2V8l3-4 3 1Zm3 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  profile: "M12 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM3 22v-3a9 9 0 0 1 18 0v3Z",
  password: "M8 2a6 6 0 1 0 4.5 10L16 15h3v3h3v-6l-8-4a6 6 0 0 0-6-6Zm-2 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z",
  history: "M12 2a10 10 0 1 1-9 14l2-1a8 8 0 1 0 1-9l3 3H1V1l3 3a10 10 0 0 1 8-2Zm-1 4h2v5l4 2-1 2-5-3Z",
  categories: "M2 2h10l10 10-10 10L2 12Zm5 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
};

function NavIcon({ icon, solid = false }: { icon: AdminNavIcon; solid?: boolean }) {
  const className = "size-[18px] shrink-0 transition-transform duration-200 group-hover:translate-x-0.5";
  if (solid) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d={SOLID_PATHS[icon]} fillRule="evenodd" clipRule="evenodd" />
      </svg>
    );
  }
  const Icon = ICONS[icon];
  return <Icon className={className} aria-hidden="true" />;
}

export function AdminSidebarNav({
  items,
  onNavigate,
}: {
  items: AdminNavItem[];
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const counts = useRequestCounts();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const links = items.flatMap((item) => item.type === "group" ? [...(item.href ? [{ href: item.href }] : []), ...item.children] : [item]);
  const activeHref = links
    .filter((link) => matchesPath(pathname, link.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="flex flex-col gap-0.5 overflow-x-hidden" aria-label="เมนูผู้ดูแลระบบ">
      {items.map((item) => {
        if (item.type === "group") {
          const groupActive = (Boolean(item.href) && item.href === activeHref) || item.children.some((child) => child.href === activeHref);
          const isOpen = expanded[item.id] ?? groupActive;
          const submenuId = `admin-nav-${item.id}`;
          // Shown on the group itself so a collapsed group still says something is waiting.
          const waiting = [...new Set([item.href, ...item.children.map((child) => child.href)])]
            .reduce((sum, href) => sum + (href ? (counts[href] ?? 0) : 0), 0);

          return (
            <div key={item.id}>
              {item.href ? (
                <div className={`group flex items-center rounded-lg ${groupActive ? "font-medium text-primary" : "text-muted-foreground"}`}>
                  <Link
                    href={item.href}
                    aria-current={item.href === activeHref ? "page" : undefined}
                    onClick={onNavigate}
                    className={`flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-3 text-sm hover:bg-secondary hover:text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${item.href === activeHref ? "bg-primary/10" : ""}`}
                  >
                    <NavIcon icon={item.icon} solid />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {!isOpen && <RequestBadge count={waiting} />}
                  </Link>
                  <button
                    type="button"
                    aria-label={`เมนูย่อย${item.label}`}
                    aria-expanded={isOpen}
                    aria-controls={submenuId}
                    onClick={() => setExpanded((current) => ({ ...current, [item.id]: !isOpen }))}
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <ChevronDown className={`size-4 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
              ) : (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={submenuId}
                onClick={() => setExpanded((current) => ({ ...current, [item.id]: !isOpen }))}
                className={`group flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  groupActive ? "font-medium text-primary" : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
                }`}
              >
                <NavIcon icon={item.icon} solid />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {/* Open groups show each child's own count, so the total would only repeat them. */}
                {!isOpen && <RequestBadge count={waiting} />}
                <ChevronDown className={`size-4 shrink-0 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`} />
              </button>
              )}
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
                      className={`group flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                        active ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-secondary hover:text-secondary-foreground"
                      }`}
                    >
                      {child.icon && <NavIcon icon={child.icon} />}
                      <span className="min-w-0 flex-1 truncate">{child.label}</span>
                      <RequestBadge count={counts[child.href] ?? 0} />
                      <span aria-hidden="true" className="w-4 shrink-0" />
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
            <NavIcon icon={item.icon ?? "dashboard"} solid />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            <RequestBadge count={counts[item.href] ?? 0} />
            <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
              {active && <span className="size-1.5 rounded-full bg-primary" />}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
