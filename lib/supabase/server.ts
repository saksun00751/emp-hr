import { createClient } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "./env";

/**
 * Server-side Supabase client for use in Server Components, Route Handlers,
 * Server Actions, and the service layer (`lib/*.ts`). Uses the anon key, so
 * RLS still applies — this is not a privilege-escalation path, just a
 * client that runs on the server.
 *
 * Deliberately not guarded with the `server-only` package: this is the
 * client integration tests call directly (per the spec's Testing
 * Decisions — no mocking of the Supabase client), and `server-only` throws
 * unconditionally when imported outside a bundler that sets the
 * `react-server` resolve condition (e.g. plain Node/Vitest), which would
 * break every test that exercises the service layer. Nothing here reads
 * privileged secrets — only `NEXT_PUBLIC_*` env vars — so accidentally
 * importing it into a Client Component is not a security issue, just a
 * wasted client instantiation.
 *
 * Cookie-based session forwarding for logged-in Owner/Admin requests
 * (ADR-0001) is added by the auth ticket; this ticket only establishes the
 * client itself.
 */
export function createServerSupabaseClient() {
  return createClient(getSupabaseUrl(), getSupabaseAnonKey());
}
