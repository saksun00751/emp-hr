import { EmployeeAppAuthError } from "./employee-app-auth";
import { EmployeeAuthError } from "./employee-auth";
import { LineError } from "./line";

/** Custom URL scheme the Android app registers; the callback page hands control back through it. */
export const APP_SCHEME = "vconnect://line";

export function lineErrorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

const STATUS_BY_CODE: Record<LineError["code"], number> = {
  not_configured: 503,
  invalid_state: 400,
  line_failed: 502,
  already_linked: 409,
  not_linked: 409,
  invalid_code: 401,
};

/** Shared catch block of the Employee App LINE route handlers. */
export function handleLineRouteError(error: unknown): Response {
  if (error instanceof EmployeeAppAuthError) return lineErrorResponse(401, error.code, error.message);
  if (error instanceof EmployeeAuthError) return lineErrorResponse(401, error.code, error.message);
  if (error instanceof LineError) return lineErrorResponse(STATUS_BY_CODE[error.code], error.code, error.message);
  return lineErrorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
}

/** `vconnect://line/<path>?k=v…` */
export function appDeepLink(path: "linked" | "login", params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return `${APP_SCHEME}/${path}${query ? `?${query}` : ""}`;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * The page LINE's redirect lands on in the phone's browser. It sends the user back to the app through the
 * custom scheme (script + meta refresh) and keeps a visible button in case the browser blocks the automatic hop.
 */
export function returnToAppPage(deepLink: string, title: string, message: string, ok: boolean): Response {
  const link = escapeHtml(deepLink);
  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="0;url=${link}"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#ecebe6;color:#1f2023}
main{max-width:340px;padding:28px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{color:#5b5d64;line-height:1.5;margin:0 0 20px}
a{display:inline-block;background:${ok ? "#06c755" : "#ff6b00"};color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:10px}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a href="${link}">กลับไปที่แอป V-Connect</a></main>
<script>location.replace(${JSON.stringify(deepLink).replace(/</g, "\\u003c")});</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
