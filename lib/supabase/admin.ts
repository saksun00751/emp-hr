import { createClient } from "@supabase/supabase-js";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "./env";

/**
 * Service-role Supabase client. Bypasses RLS entirely — never import this
 * outside the service layer (`lib/*.ts`) and never expose it to the client.
 *
 * Per the spec's testing/permission design, the service layer is expected
 * to enforce the permission matrix in code (with RLS as defense in depth,
 * see spec "Implementation Decisions"); admin operations that must act
 * across rows regardless of the caller's own RLS-visible rows (e.g. an
 * Owner creating another Admin's `auth.users` row) go through this client.
 *
 * Deliberately not guarded with the `server-only` package — see the note
 * in `./server.ts`. The real guard here is `getSupabaseServiceRoleKey()`:
 * `SUPABASE_SERVICE_ROLE_KEY` is not `NEXT_PUBLIC_`-prefixed, so it is
 * simply absent (and this throws) in any browser bundle.
 */
export function createServiceRoleSupabaseClient() {
  return createClient(getSupabaseUrl(), getSupabaseServiceRoleKey(), {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
