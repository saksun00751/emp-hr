"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { confirmTelegramLinkAction, type TelegramLinkState } from "./actions";

const initialState: TelegramLinkState = {};

export function ConfirmTelegramForm({ code }: { code: string }) {
  const [state, action, pending] = useActionState(confirmTelegramLinkAction, initialState);

  if (state.linked) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          เชื่อมบัญชีเรียบร้อยแล้ว กลับไปกดอนุมัติในกลุ่ม Telegram ได้เลย
        </p>
        <Link href="/admin" className="text-sm underline">ไปหน้าหลังบ้าน</Link>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="code" value={code} />
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      <Button type="submit" disabled={pending} size="lg">
        {pending ? "กำลังเชื่อมบัญชี..." : "ยืนยันการเชื่อม"}
      </Button>
    </form>
  );
}
