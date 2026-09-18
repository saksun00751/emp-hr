import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { EmployeeAuthError, changePassword } from "@/lib/employee-auth";

export const runtime = "nodejs";

interface ChangePasswordBody {
  new_password?: string;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let body: ChangePasswordBody;
    try {
      body = (await request.json()) as ChangePasswordBody;
    } catch {
      return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
    }

    if (!body.new_password) {
      return errorResponse(400, "invalid_request", "กรุณากรอกรหัสผ่านใหม่");
    }

    await changePassword(personId, body.new_password);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof EmployeeAuthError) {
      return errorResponse(422, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
