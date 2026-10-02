import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Shared look of the admin request cards (corrections, password resets): decision buttons and a labelled fact. */
export const APPROVE_BUTTON = "h-10 gap-2 [&_svg]:size-4 bg-emerald-600 px-4 text-white shadow-sm hover:bg-emerald-700 focus-visible:ring-emerald-600/30 md:h-9 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400";
export const REJECT_BUTTON = "h-10 gap-2 [&_svg]:size-4 border-destructive/40 px-4 text-destructive hover:bg-destructive/10 hover:text-destructive md:h-9";
export const CONFIRM_REJECT_BUTTON = "h-10 gap-2 self-start bg-destructive px-4 text-white hover:bg-destructive/90 md:h-9";

export const STATUS_PENDING = "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200";
export const STATUS_DONE = "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200";
export const STATUS_REJECTED = "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200";

export function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return <div className="flex min-w-0 items-start gap-2.5">
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" aria-hidden /></span>
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm font-medium">{children}</dd>
    </div>
  </div>;
}
