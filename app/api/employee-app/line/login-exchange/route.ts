import { loginVerifiedPerson } from "@/lib/employee-auth";
import { consumeLoginCode } from "@/lib/line";
import { handleLineRouteError, lineErrorResponse } from "@/lib/line-route";

export const runtime = "nodejs";

/** Body `{ "code": string }`: trades the one-time code from the LINE Login hand-over for a token pair (same shape as /login). */
export async function POST(request: Request) {
  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return lineErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  }
  if (typeof body.code !== "string" || !/^[0-9a-f]{64}$/.test(body.code)) {
    return lineErrorResponse(400, "invalid_request", "รหัสไม่ถูกต้อง");
  }
  try {
    const personId = await consumeLoginCode(body.code);
    const tokens = await loginVerifiedPerson(personId);
    return Response.json({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expires_in: tokens.accessTokenExpiresIn,
      must_change_password: tokens.mustChangePassword,
    });
  } catch (error) {
    return handleLineRouteError(error);
  }
}
