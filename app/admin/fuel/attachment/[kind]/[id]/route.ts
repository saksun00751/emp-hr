import { signFuelAttachment } from "@/lib/fuel/attachments";
import { getIssue } from "@/lib/fuel/issues";
import { getReceipt } from "@/lib/fuel/receipts";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return new Response("not found", { status: 404 });
  }
  const supabase = await createServerActionSupabaseClient();

  try {
    const path =
      kind === "receipt"
        ? (await getReceipt(supabase, id))?.attachmentPath
        : kind === "issue"
          ? (await getIssue(supabase, id))?.photoPath
          : null;
    if (!path) return new Response("not found", { status: 404 });
    return Response.redirect(await signFuelAttachment(path), 302);
  } catch (err) {
    if (err instanceof PermissionDeniedError) return new Response("forbidden", { status: 403 });
    throw err;
  }
}
