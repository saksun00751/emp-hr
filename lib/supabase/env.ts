/**
 * Central place to read and validate the env vars the Supabase clients need.
 * Throws early with a clear message instead of letting `createClient` fail
 * later with an opaque "supabaseUrl is required" error.
 */
function required(name: string, value: string | undefined): string {
  if (!value?.trim() || value.startsWith("replace-with-")) {
    throw new Error(
      `Missing required environment variable: ${name}. See .env.local.example.`
    );
  }
  return value.trim();
}

export function getSupabaseUrl(): string {
  // Next.js only includes public variables in browser bundles when the
  // property access is static; process.env[name] is not substituted.
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function getSupabaseAnonKey(): string {
  return required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Server-only. Never import this from client components. */
export function getSupabaseServiceRoleKey(): string {
  return required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
}
