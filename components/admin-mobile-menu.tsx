"use client";

import { Menu } from "lucide-react";
import { useState } from "react";
import { logoutAction } from "@/app/admin/actions";
import { AdminSidebarNav, type AdminNavItem } from "@/components/admin-sidebar-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { SiteLogo } from "@/components/site-logo";
import { RequestBadge, useRequestCounts } from "@/components/admin-request-alerts";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

interface AdminMobileMenuProps {
  items: AdminNavItem[];
  siteName: string;
  logoUrl: string | null;
  username: string;
  displayName: string;
  roleLabel: string;
  themePreference: "light" | "dark" | null;
}

export function AdminMobileMenu({
  items,
  siteName,
  logoUrl,
  username,
  displayName,
  roleLabel,
  themePreference,
}: AdminMobileMenuProps) {
  const [open, setOpen] = useState(false);
  const waiting = Object.values(useRequestCounts()).reduce((sum, count) => sum + count, 0);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button type="button" variant="outline" size="icon" className="relative lg:hidden" />
        }
      >
        <Menu />
        <span className="sr-only">เปิดเมนู</span>
        <RequestBadge count={waiting} className="absolute -right-2 -top-2" />
      </SheetTrigger>
      <SheetContent side="left" className="w-[min(88vw,22rem)] gap-0 border-primary/20 bg-background p-0">
        <SheetHeader className="border-b border-primary/15 bg-secondary/60 px-5 py-5">
          <div className="flex items-center gap-3">
            <SiteLogo logoUrl={logoUrl} name={siteName} size={36} />
            <div>
              <SheetTitle>{siteName}</SheetTitle>
              <SheetDescription>ระบบหลังบ้านฝ่ายบุคคล</SheetDescription>
            </div>
          </div>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <AdminSidebarNav
            items={items}
            onNavigate={() => setOpen(false)}
          />
        </div>
        <SheetFooter className="border-t border-primary/15 bg-secondary/35">
          <div className="flex items-center gap-3 rounded-lg px-1 py-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary font-semibold text-primary">
              {displayName.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate font-medium">{displayName}</p>
              <p className="truncate text-xs text-muted-foreground">@{username} · {roleLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle initialPreference={themePreference} />
            <form action={logoutAction} className="flex-1">
              <Button type="submit" variant="outline" className="w-full">
                ออกจากระบบ
              </Button>
            </form>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
