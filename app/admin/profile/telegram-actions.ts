"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { telegramLinkStore } from "@/lib/telegram-link";

/** Removes only the signed-in account's own link. */
export async function unlinkTelegramAction(): Promise<void> {
  const profile = await getCurrentProfile(await createServerActionSupabaseClient());
  if (!profile) redirect("/login");
  await telegramLinkStore().removeLink(profile.id);
  revalidatePath("/admin/profile");
}
