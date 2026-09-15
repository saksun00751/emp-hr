"use server";

import { revalidatePath } from "next/cache";
import { updateContentBlock } from "@/lib/website-content";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

/**
 * Ticket 08: the single Server Action behind a content block's edit form
 * -- a thin wrapper around `lib/website-content.ts#updateContentBlock`, no
 * business logic here, per the spec's "UI contains no business logic"
 * testing decision. `updateContentBlock` re-checks
 * `website_content:update` itself (and RLS backs that up at the database
 * layer), so an Admin who somehow reached this form or called this action
 * directly still gets denied.
 */

export interface UpdateContentBlockState {
  error?: string;
  success?: boolean;
}

export async function updateContentBlockAction(
  _prevState: UpdateContentBlockState,
  formData: FormData
): Promise<UpdateContentBlockState> {
  const blockId = formData.get("blockId")?.toString() ?? "";
  const pageId = formData.get("pageId")?.toString() ?? "";
  const content = formData.get("content")?.toString() ?? "";

  if (!blockId || !pageId) {
    return { error: "Invalid content block." };
  }

  const supabase = await createServerActionSupabaseClient();

  try {
    await updateContentBlock(supabase, blockId, content);
    revalidatePath(`/admin/website-content/${pageId}`);
    return { success: true };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Could not save the change.",
    };
  }
}
