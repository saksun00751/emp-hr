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

export function getFuelExternalAppPublicKey(): string {
  return required("FUEL_EXTERNAL_APP_PUBLIC_KEY", process.env.FUEL_EXTERNAL_APP_PUBLIC_KEY).replace(/\\n/g, "\n");
}

export function getFuelExternalAppIssuer(): string {
  return required("FUEL_EXTERNAL_APP_ISSUER", process.env.FUEL_EXTERNAL_APP_ISSUER);
}

export function getFuelExternalAppAudience(): string {
  return required("FUEL_EXTERNAL_APP_AUDIENCE", process.env.FUEL_EXTERNAL_APP_AUDIENCE);
}

/**
 * Server-only. Unlike the Fuel API's key pair (this system only ever holds
 * the public half), this system both signs and verifies Employee App Access
 * Tokens (ADR-0009), so a single shared HS256 secret is enough — never send
 * this to a client or to the Employee App.
 */
export function getEmployeeAppJwtSecret(): string {
  return required("EMPLOYEE_APP_JWT_SECRET", process.env.EMPLOYEE_APP_JWT_SECRET);
}
