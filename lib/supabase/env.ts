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

/**
 * Server-only. This system both signs and verifies Employee App Access
 * Tokens (ADR-0009), so a single shared HS256 secret is enough — never send
 * this to a client or to the Employee App.
 */
export function getEmployeeAppJwtSecret(): string {
  return required("EMPLOYEE_APP_JWT_SECRET", process.env.EMPLOYEE_APP_JWT_SECRET);
}

/** LINE integration settings, or null when LINE is not configured (the app then shows "not available"). */
export interface LineConfig {
  /** LINE Login channel. */
  loginChannelId: string;
  loginChannelSecret: string;
  /** Messaging API channel access token, used to push notifications. Optional: without it links work but nothing is pushed. */
  messagingAccessToken: string | null;
  /** Public https origin of this system, e.g. https://hr.example.com. `/api/line/callback` on it is the LINE Login callback URL. */
  publicBaseUrl: string;
}

export function getLineConfig(): LineConfig | null {
  const id = process.env.LINE_LOGIN_CHANNEL_ID?.trim();
  const secret = process.env.LINE_LOGIN_CHANNEL_SECRET?.trim();
  const base = process.env.APP_PUBLIC_BASE_URL?.trim();
  if (!id || !secret || !base || [id, secret, base].some((v) => v.startsWith("replace-with-"))) return null;
  const token = process.env.LINE_MESSAGING_ACCESS_TOKEN?.trim();
  return {
    loginChannelId: id,
    loginChannelSecret: secret,
    messagingAccessToken: token && !token.startsWith("replace-with-") ? token : null,
    publicBaseUrl: base.replace(/\/+$/, ""),
  };
}
