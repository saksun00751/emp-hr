import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";

/**
 * Cookie-backed Supabase client for use inside Server Components, Server
 * Actions, and Route Handlers — the pieces of the app that run inside a
 * real Next.js request and can therefore read (and, outside plain Server
 * Components, write) the request's cookies via `next/headers`.
 *
 * This is what makes a session created by `signInWithUsername` (lib/auth.ts)
 * durable across requests (ADR-0001's "session management" concern): Auth
 * sets/refreshes its session tokens by calling `cookies().set(...)`, and
 * every subsequent request reads them back the same way.
 *
 * Server Components are only allowed to *read* cookies, not set them — the
 * `setAll` below is a no-op there (wrapped in try/catch), which is fine
 * because the middleware/session-refresh story for that case is out of
 * scope for this ticket (login/logout both happen through Server Actions,
 * which can set cookies). This mirrors Supabase's own documented pattern
 * for the Next.js App Router.
 *
 * Deliberately separate from `./server.ts`'s plain client: that one has no
 * cookie storage at all and is what the integration tests and
 * `lib/auth.ts`'s default client use, since tests run outside any Next.js
 * request/response cycle and don't have cookies to read or write.
 */
export async function createServerActionSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component during render, which can't set
          // cookies. Safe to ignore here: this ticket's Server Components
          // only ever read the session, never mutate it.
        }
      },
    },
  });
}
