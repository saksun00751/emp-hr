"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/** Side panel opened by `?item=<id>`; closing it navigates back to the same page without the param. */
export function HistorySheet({ title, closeHref, children }: { title: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  return <Sheet open onOpenChange={(open) => { if (!open) router.push(closeHref); }}>
    <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
      <SheetHeader><SheetTitle>{title}</SheetTitle></SheetHeader>
      <div className="px-4 pb-4">{children}</div>
    </SheetContent>
  </Sheet>;
}
