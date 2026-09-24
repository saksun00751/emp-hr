import type { SupabaseClient } from "@supabase/supabase-js";
import { getIssue } from "./issues";
import { getReceipt } from "./receipts";
import { getTransfer } from "./transfers";

/**
 * Storage path to sign for the admin attachment route, read from the
 * permission-gated record (never from the client). `n` is the 1-based photo
 * number and only applies to issues and transfers (1 = main photo, 2-3 = extra photos).
 * Returns null when there is nothing to show; throws PermissionDeniedError.
 */
export async function resolveFuelAttachmentPath(
  supabase: SupabaseClient,
  kind: string,
  id: string,
  n: number
): Promise<string | null> {
  if (!Number.isInteger(n) || n < 1 || n > 3) return null;
  if (kind === "receipt") return n === 1 ? ((await getReceipt(supabase, id))?.attachmentPath ?? null) : null;
  if (kind === "issue") {
    const issue = await getIssue(supabase, id);
    if (!issue) return null;
    return (n === 1 ? issue.photoPath : issue.extraPhotoPaths[n - 2]) ?? null;
  }
  if (kind === "transfer") {
    const transfer = await getTransfer(supabase, id);
    if (!transfer) return null;
    return (n === 1 ? transfer.photoPath : transfer.extraPhotoPaths[n - 2]) ?? null;
  }
  return null;
}
