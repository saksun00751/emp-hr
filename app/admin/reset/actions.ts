"use server";

import { revalidatePath } from "next/cache";
import { executeReset, previewReset, type ResetResult } from "@/lib/data-reset";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

const message = (err: unknown) => (err instanceof Error ? err.message : "เกิดข้อผิดพลาด");

export async function previewResetAction(key: string): Promise<{ counts?: Record<string, number>; error?: string }> {
  try {
    return { counts: await previewReset(await createServerActionSupabaseClient(), key) };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function executeResetAction(key: string, confirmation: string): Promise<{ result?: ResetResult; error?: string }> {
  try {
    const result = await executeReset(await createServerActionSupabaseClient(), key, confirmation);
    revalidatePath("/", "layout");
    return { result };
  } catch (err) {
    return { error: message(err) };
  }
}
