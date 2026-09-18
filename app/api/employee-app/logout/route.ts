import { logout } from "@/lib/employee-auth";

export const runtime = "nodejs";

interface LogoutBody {
  refresh_token?: string;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  let body: LogoutBody;
  try {
    body = (await request.json()) as LogoutBody;
  } catch {
    return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  }

  if (!body.refresh_token) {
    return errorResponse(400, "invalid_request", "ไม่พบ refresh token");
  }

  await logout(body.refresh_token);
  return new Response(null, { status: 204 });
}
