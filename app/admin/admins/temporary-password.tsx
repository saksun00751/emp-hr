"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";

export function TemporaryPassword({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function copyPassword() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 dark:border-amber-800/70 dark:bg-amber-950/30">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300">
          <KeyRound className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">รหัสผ่านชั่วคราว</p>
          <p className="mt-0.5 text-xs text-amber-800/80 dark:text-amber-200/75">แสดงเพียงครั้งเดียว กรุณาคัดลอกและส่งให้เจ้าตัวผ่านช่องทางที่ปลอดภัย</p>
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-300/70 bg-background p-1.5 pl-3 dark:border-amber-800">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-sm font-semibold text-foreground">{value}</code>
            <Button type="button" variant="outline" size="sm" onClick={copyPassword} aria-label="คัดลอกรหัสผ่านชั่วคราว">
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? "คัดลอกแล้ว" : "คัดลอก"}
            </Button>
          </div>
          <span className="sr-only" aria-live="polite">{copied ? "คัดลอกรหัสผ่านแล้ว" : ""}</span>
        </div>
      </div>
    </div>
  );
}
