import { signFuelAttachment } from "@/lib/fuel/attachments";
import { resolveFuelAttachmentPath } from "@/lib/fuel/attachment-path";
import { PermissionDeniedError } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return new Response("not found", { status: 404 });
  }
  // Optional photo number, 1..3 (issues, transfers and app receipts; a missing photo is a 404). Anything else is a 404.
  const rawN = new URL(request.url).searchParams.get("n");
  const n = rawN === null ? 1 : /^[1-3]$/.test(rawN) ? Number(rawN) : 0;
  if (n === 0) return new Response("not found", { status: 404 });

  const supabase = await createServerActionSupabaseClient();
  try {
    const path = await resolveFuelAttachmentPath(supabase, kind, id, n);
    if (!path) return new Response("not found", { status: 404 });
    return Response.redirect(await signFuelAttachment(path), 302);
  } catch (err) {
    if (err instanceof PermissionDeniedError) return new Response("forbidden", { status: 403 });
    throw err;
  }
}
