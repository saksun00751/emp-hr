"use client";

import Link from "next/link";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { logoutAction } from "@/app/admin/actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function AdminProfileMenu({ username, displayName, roleLabel }: { username: string; displayName: string; roleLabel: string }) {
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-10 min-h-11 items-center gap-2 rounded-lg border border-primary/20 bg-background/75 px-2 text-sm font-medium text-foreground shadow-sm transition hover:bg-primary/10 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-0 sm:px-3">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {initials}
        </span>
        <span className="hidden max-w-32 truncate text-sm sm:block">{displayName}</span>
        <ChevronDown className="size-4 text-muted-foreground" />
        <span className="sr-only">เปิดเมนูโปรไฟล์</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60 border-primary/15">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-2">
            <span className="block truncate text-sm font-semibold text-foreground">{displayName}</span>
            <span className="mt-0.5 block truncate font-normal">@{username} · {roleLabel}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/admin/profile" />} className="px-2 py-2">
          <UserRound />
          โปรไฟล์ของฉัน
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={logoutAction}>
          <DropdownMenuItem
            render={<button type="submit" className="w-full" />}
            nativeButton
            variant="destructive"
            className="px-2 py-2"
          >
            <LogOut />
            ออกจากระบบ
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
