"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface AdminNavLink {
  href: string;
  label: string;
  description?: string;
}

function NavIcon({ href }: { href: string }) {
  const path = href === "/admin" ? "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h6v6h-6v-6Z" : href.includes("employees") || href.includes("admins") ? "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" : href.includes("permissions") ? "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Zm0-13v6m-3-3h6" : href.includes("website") ? "M3 4h18v16H3V4Zm0 5h18M7 6.5h.01M10 6.5h.01" : "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm0-12v2m0 13v2m8.5-8.5h-2m-13 0h-2m14.5-6-1.5 1.5m-9 9L5 19m14-14-1.5 1.5m-9 9L5 19";
  return <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

/**
 * Sidebar nav link list — a client component only because active-link
 * highlighting needs `usePathname()`, which isn't available in the
 * (async, server) `AdminLayout` that renders this. The link list itself
 * (which links to show, permission-gated) is still decided server-side
 * in `app/admin/layout.tsx` and passed in as a prop, not recomputed here.
 */
export function AdminSidebarNav({ links }: { links: AdminNavLink[] }) {
  const pathname = usePathname();

  return (
    <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Admin navigation">
      {links.map((link) => {
        const active =
          link.href === "/admin"
            ? pathname === "/admin"
            : pathname === link.href || pathname.startsWith(`${link.href}/`);

        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`group flex min-w-max items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all lg:min-w-0 ${
              active
                ? "bg-violet-100 font-semibold text-violet-700 dark:bg-violet-950/50 dark:text-violet-300"
                : "text-slate-500 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            }`}
          >
            <NavIcon href={link.href} />
            <span className="min-w-0"><span className="block">{link.label}</span>{link.description && <span className={`hidden truncate text-[11px] font-normal lg:block ${active ? "text-blue-500 dark:text-blue-300" : "text-slate-400 group-hover:text-slate-500"}`}>{link.description}</span>}</span>
          </Link>
        );
      })}
    </nav>
  );
}
