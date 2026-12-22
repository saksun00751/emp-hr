"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import type { SupplyActionState } from "./actions";

/** A form bound to a server action: shows its notice/error as a toast and calls onDone on success. */
export function ActionForm({ action, children, className, onDone }: {
  action: (previous: SupplyActionState, form: FormData) => Promise<SupplyActionState>;
  children: (pending: boolean) => ReactNode;
  className?: string;
  onDone?: () => void;
}) {
  const [state, formAction, pending] = useActionState(action, {} as SupplyActionState);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (state.notice) { toast.success(state.notice); queueMicrotask(() => done.current?.()); }
    else if (state.error) toast.error(state.error);
  }, [state]);
  return <form action={formAction} className={className}>
    {children(pending)}
    {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
  </form>;
}
