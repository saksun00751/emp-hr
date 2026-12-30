import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { findTelegramCode, telegramLinkStore } from "@/lib/telegram-link";
import { ConfirmTelegramForm } from "./confirm-form";

export const metadata = {
  title: "เชื่อมบัญชี Telegram",
};

/**
 * Landing page of the one-time link the Telegram bot sends. Outside `/admin`
 * so that signing in can return here with the code. Nothing is linked until
 * the user confirms, after seeing which Telegram account it is.
 */
export default async function TelegramLinkPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const { code: raw } = await searchParams;
  const code = typeof raw === "string" ? raw : "";
  const profile = await getCurrentProfile(await createServerActionSupabaseClient());

  if (!profile) {
    redirect(`/login?next=${encodeURIComponent(`/telegram-link?code=${code}`)}`);
  }
  if (requiresPasswordChange(profile)) {
    redirect("/change-password");
  }

  const found = profile.is_active ? await findTelegramCode(telegramLinkStore(), code) : null;

  return (
    <div data-theme-content className="flex flex-1 items-center justify-center bg-zinc-50 px-6 py-12 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-xl bg-popover p-6 text-popover-foreground shadow-sm ring-1 ring-foreground/10">
        <h1 className="text-2xl font-semibold">เชื่อมบัญชี Telegram</h1>
        {found ? (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              ผูก Telegram <strong>{found.label}</strong> กับบัญชี <strong>{profile.username}</strong> ({profile.display_name}) ใช่ไหม
              ผู้ที่ใช้ Telegram นี้จะอนุมัติคำขอได้ตามสิทธิ์ของบัญชีคุณ
            </p>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">หากคุณไม่ได้เป็นคนขอลิงก์นี้ ให้ปิดหน้านี้</p>
            <ConfirmTelegramForm code={code} />
          </>
        ) : (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            ลิงก์ไม่ถูกต้อง หมดอายุ หรือถูกใช้ไปแล้ว กรุณาพิมพ์ /start กับบอตอีกครั้ง
          </p>
        )}
      </div>
    </div>
  );
}
