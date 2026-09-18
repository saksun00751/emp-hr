import { EmployeeAuthError, refresh } from "@/lib/employee-auth";

export const runtime = "nodejs";

interface RefreshBody {
  refresh_token?: string;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let body: RefreshBody;
  try {
    body = (await request.json()) as RefreshBody;
  } catch {
    return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  }

  if (!body.refresh_token) {
    return errorResponse(400, "invalid_request", "ไม่พบ refresh token");
  }

  try {
    const tokens = await refresh(body.refresh_token);
    return Response.json({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
      expires_in: tokens.accessTokenExpiresIn,
      must_change_password: tokens.mustChangePassword,
    });
  } catch (error) {
    if (error instanceof EmployeeAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
