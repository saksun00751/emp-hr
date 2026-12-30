import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { loadPendingRequests } from "@/lib/admin-request-alerts";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

const headers = { "Cache-Control": "no-store" };

/** Pending request counts for the admin panel's badges. The /admin layout's gate does not cover route handlers. */
export async function GET() {
  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) return Response.json({ error: "unauthorized" }, { status: 401, headers });
  if (requiresPasswordChange(profile)) return Response.json({ error: "password_change_required" }, { status: 403, headers });
  return Response.json({ groups: await loadPendingRequests(supabase, profile) }, { headers });
}
