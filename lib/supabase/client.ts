import { createClient } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";

/**
 * Browser-side Supabase client, safe to import from Client Components.
 * Uses only the public URL + anon key (both `NEXT_PUBLIC_`), so it is
 * subject to RLS like any other anonymous/authenticated request.
 *
 * Session/cookie persistence for Owner/Admin login (ADR-0001) is wired up
 * in the auth ticket; this ticket only establishes the client itself.
 */
export function createBrowserSupabaseClient() {
  return createClient(getSupabaseUrl(), getSupabaseAnonKey());
}
