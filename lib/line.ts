import crypto from "node:crypto";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { getEmployeeAppJwtSecret, getLineConfig, type LineConfig } from "./supabase/env";

/**
 * LINE integration for the Employee App (link an account, sign in with it, receive notifications).
 * Everything here is server-side; the app only ever sees the authorize URL and the results.
 */

export const LINE_AUTHORIZE_URL = "https://access.line.me/oauth2/v2.1/authorize";
const LINE_TOKEN_URL = "https://api.line.me/oauth2/v2.1/token";
const LINE_PROFILE_URL = "https://api.line.me/v2/profile";
const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";

export class LineError extends Error {
  constructor(
    public readonly code: "not_configured" | "invalid_state" | "line_failed" | "already_linked" | "not_linked" | "invalid_code",
    message: string
  ) {
    super(message);
    this.name = "LineError";
  }
}

export function requireLineConfig(): LineConfig {
  const config = getLineConfig();
  if (!config) throw new LineError("not_configured", "ยังไม่ได้ตั้งค่าการเชื่อมต่อ LINE");
  return config;
}

export function callbackUrl(config: LineConfig): string {
  return `${config.publicBaseUrl}/api/line/callback`;
}

// ------------------------------------------------------------------ state

/** What the OAuth `state` carries. `link` is bound to the signed-in employee; `login` has no identity yet. */
export type LineState = { purpose: "link"; personId: string } | { purpose: "login" };

const STATE_TTL_SECONDS = 10 * 60;

function stateKey(): Buffer {
  // Domain-separated from the access-token signing use of the same secret.
  return crypto.createHmac("sha256", getEmployeeAppJwtSecret()).update("line-oauth-state").digest();
}

const b64 = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

/** `payload.signature`, tamper-evident and short-lived; not secret (LINE echoes it back to the callback). */
export function signState(state: LineState, now: number = Date.now(), key: Buffer = stateKey()): string {
  const payload = b64(JSON.stringify({ ...state, n: crypto.randomBytes(8).toString("hex"), exp: Math.floor(now / 1000) + STATE_TTL_SECONDS }));
  const sig = b64(crypto.createHmac("sha256", key).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyState(token: string | null | undefined, now: number = Date.now(), key: Buffer = stateKey()): LineState {
  const invalid = () => new LineError("invalid_state", "คำขอเชื่อมต่อ LINE หมดอายุหรือไม่ถูกต้อง กรุณาลองใหม่");
  const [payload, sig] = (token ?? "").split(".");
  if (!payload || !sig) throw invalid();
  const expected = crypto.createHmac("sha256", key).update(payload).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw invalid();
  let data: { purpose?: string; personId?: string; exp?: number };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  if (typeof data.exp !== "number" || data.exp * 1000 < now) throw invalid();
  if (data.purpose === "login") return { purpose: "login" };
  if (data.purpose === "link" && typeof data.personId === "string") return { purpose: "link", personId: data.personId };
  throw invalid();
}

/** The LINE Login URL the app opens in the browser (or the LINE app). `bot_prompt=aggressive` asks the user to add the Official Account. */
export function buildAuthorizeUrl(config: LineConfig, state: string): string {
  const url = new URL(LINE_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.loginChannelId);
  url.searchParams.set("redirect_uri", callbackUrl(config));
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "profile openid");
  url.searchParams.set("bot_prompt", "aggressive");
  return url.toString();
}

// ------------------------------------------------------------- LINE calls

export interface LineProfile {
  userId: string;
  displayName: string | null;
  pictureUrl: string | null;
}

/** Trades the callback `code` for the user's LINE profile. */
export async function fetchProfileForCode(config: LineConfig, code: string): Promise<LineProfile> {
  const tokenRes = await fetch(LINE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(config),
      client_id: config.loginChannelId,
      client_secret: config.loginChannelSecret,
    }),
  });
  if (!tokenRes.ok) throw new LineError("line_failed", "LINE ไม่ยืนยันการเข้าสู่ระบบ กรุณาลองใหม่");
  const { access_token: accessToken } = (await tokenRes.json()) as { access_token?: string };
  if (!accessToken) throw new LineError("line_failed", "LINE ไม่ยืนยันการเข้าสู่ระบบ กรุณาลองใหม่");

  const profileRes = await fetch(LINE_PROFILE_URL, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!profileRes.ok) throw new LineError("line_failed", "อ่านข้อมูลบัญชี LINE ไม่สำเร็จ กรุณาลองใหม่");
  const p = (await profileRes.json()) as { userId?: string; displayName?: string; pictureUrl?: string };
  if (!p.userId) throw new LineError("line_failed", "อ่านข้อมูลบัญชี LINE ไม่สำเร็จ กรุณาลองใหม่");
  return { userId: p.userId, displayName: p.displayName ?? null, pictureUrl: p.pictureUrl ?? null };
}

// ------------------------------------------------------------------ links

export interface LineStatus {
  /** False when the server has no LINE settings: the app shows the feature as not available yet. */
  available: boolean;
  linked: boolean;
  displayName: string | null;
  pictureUrl: string | null;
  notifyEnabled: boolean;
  linkedAt: string | null;
}

export async function getStatus(personId: string): Promise<LineStatus> {
  const available = getLineConfig() !== null;
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("line_links")
    .select("display_name, picture_url, notify_enabled, linked_at")
    .eq("person_id", personId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    available,
    linked: data !== null,
    displayName: data?.display_name ?? null,
    pictureUrl: data?.picture_url ?? null,
    notifyEnabled: data?.notify_enabled ?? true,
    linkedAt: data?.linked_at ?? null,
  };
}

/** Links [profile] to [personId]. A LINE account already used by another employee is refused. */
export async function linkPerson(personId: string, profile: LineProfile): Promise<void> {
  const admin = createServiceRoleSupabaseClient();
  const { data: owner, error: ownerError } = await admin
    .from("line_links")
    .select("person_id")
    .eq("line_user_id", profile.userId)
    .maybeSingle();
  if (ownerError) throw new Error(ownerError.message);
  if (owner && owner.person_id !== personId) {
    throw new LineError("already_linked", "บัญชี LINE นี้ถูกเชื่อมกับพนักงานคนอื่นแล้ว");
  }
  const { error } = await admin.from("line_links").upsert(
    {
      person_id: personId,
      line_user_id: profile.userId,
      display_name: profile.displayName,
      picture_url: profile.pictureUrl,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "person_id" }
  );
  if (error) throw new Error(error.message);
}

export async function unlink(personId: string): Promise<void> {
  const { error } = await createServiceRoleSupabaseClient().from("line_links").delete().eq("person_id", personId);
  if (error) throw new Error(error.message);
}

export async function setNotifyEnabled(personId: string, enabled: boolean): Promise<void> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("line_links")
    .update({ notify_enabled: enabled, updated_at: new Date().toISOString() })
    .eq("person_id", personId)
    .select("person_id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new LineError("not_linked", "ยังไม่ได้เชื่อมต่อ LINE");
}

export async function findPersonByLineUser(lineUserId: string): Promise<string | null> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("line_links")
    .select("person_id")
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.person_id ?? null;
}

// ------------------------------------------------------- login hand-over

const LOGIN_CODE_TTL_MS = 2 * 60 * 1000;
const hashCode = (code: string) => crypto.createHash("sha256").update(code).digest("hex");

/** A one-time code the browser hands to the app after a successful LINE Login. */
export async function createLoginCode(personId: string): Promise<string> {
  const admin = createServiceRoleSupabaseClient();
  const code = crypto.randomBytes(32).toString("hex");
  // Housekeeping: expired codes are useless, drop them whenever a new one is made.
  await admin.from("line_login_codes").delete().lt("expires_at", new Date().toISOString());
  const { error } = await admin.from("line_login_codes").insert({
    code_hash: hashCode(code),
    person_id: personId,
    expires_at: new Date(Date.now() + LOGIN_CODE_TTL_MS).toISOString(),
  });
  if (error) throw new Error(error.message);
  return code;
}

/** Consumes a code (single use) and returns the employee it was issued for. */
export async function consumeLoginCode(code: string): Promise<string> {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("line_login_codes")
    .delete()
    .eq("code_hash", hashCode(code))
    .gt("expires_at", new Date().toISOString())
    .select("person_id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new LineError("invalid_code", "รหัสเข้าสู่ระบบด้วย LINE หมดอายุหรือถูกใช้แล้ว กรุณาลองใหม่");
  return data.person_id;
}

// ---------------------------------------------------------- notifications

/**
 * Pushes a text message to the employee's LINE, if they linked, have notifications on, and the Messaging API
 * token is configured. Never throws: a notification must not fail the approval or upload that triggered it.
 */
export async function notifyPerson(personId: string, text: string): Promise<void> {
  try {
    const token = getLineConfig()?.messagingAccessToken;
    if (!token) return;
    const { data } = await createServiceRoleSupabaseClient()
      .from("line_links")
      .select("line_user_id, notify_enabled")
      .eq("person_id", personId)
      .maybeSingle();
    if (!data?.notify_enabled) return;
    await fetch(LINE_PUSH_URL, {
      method: "POST",
      // Approvals wait for this push, so a stalled LINE API must not hang them.
      signal: AbortSignal.timeout(5000),
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: data.line_user_id, messages: [{ type: "text", text: text.slice(0, 4900) }] }),
    });
  } catch (error) {
    console.error("LINE notification failed", error);
  }
}

export type PushResult =
  | { status: "sent" }
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string };

/**
 * Like notifyPerson, but for callers that must know the outcome (bulk payslip send): returns a result instead
 * of swallowing it. Never throws.
 */
export async function pushMessages(personId: string, messages: object[]): Promise<PushResult> {
  try {
    const token = getLineConfig()?.messagingAccessToken;
    if (!token) return { status: "skipped", reason: "ยังไม่ได้ตั้งค่า LINE สำหรับส่งข้อความ" };
    const { data, error } = await createServiceRoleSupabaseClient()
      .from("line_links")
      .select("line_user_id, notify_enabled")
      .eq("person_id", personId)
      .maybeSingle();
    if (error) return { status: "failed", reason: "อ่านข้อมูลการเชื่อมต่อ LINE ไม่สำเร็จ" };
    if (!data) return { status: "skipped", reason: "ยังไม่เชื่อม LINE" };
    if (!data.notify_enabled) return { status: "skipped", reason: "พนักงานปิดการแจ้งเตือน LINE" };
    const response = await fetch(LINE_PUSH_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: data.line_user_id, messages }),
    });
    if (!response.ok) return { status: "failed", reason: `LINE ตอบกลับข้อผิดพลาด (${response.status})` };
    return { status: "sent" };
  } catch (error) {
    console.error("LINE push failed", error);
    return { status: "failed", reason: "ส่งข้อความไป LINE ไม่สำเร็จ" };
  }
}
