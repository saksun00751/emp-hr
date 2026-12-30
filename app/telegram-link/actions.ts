"use server";

import { redirect } from "next/navigation";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { confirmTelegramLink, telegramLinkStore } from "@/lib/telegram-link";

export interface TelegramLinkState {
  linked?: boolean;
  error?: string;
}

export async function confirmTelegramLinkAction(
  _previous: TelegramLinkState,
  form: FormData
): Promise<TelegramLinkState> {
  const profile = await getCurrentProfile(await createServerActionSupabaseClient());
  if (!profile) redirect("/login");
  if (requiresPasswordChange(profile)) redirect("/change-password");

  try {
    const linked = await confirmTelegramLink(telegramLinkStore(), profile, form.get("code")?.toString() ?? "");
    return linked
      ? { linked: true }
      : { error: "ลิงก์หมดอายุหรือถูกใช้ไปแล้ว กรุณาพิมพ์ /start กับบอตอีกครั้ง" };
  } catch (error) {
    console.error("Telegram link failed", error instanceof Error ? error.message : error);
    return { error: "เชื่อมบัญชีไม่สำเร็จ กรุณาพิมพ์ /start กับบอตแล้วลองใหม่" };
  }
}
