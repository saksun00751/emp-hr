import { EmployeeAuthError, login } from "@/lib/employee-auth";

export const runtime = "nodejs";

interface LoginBody {
  phone?: string;
  password?: string;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  }

  if (!body.phone || !body.password) {
    return errorResponse(400, "invalid_request", "กรุณากรอกเบอร์โทรศัพท์และรหัสผ่าน");
  }

  try {
    const tokens = await login(body.phone, body.password);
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
