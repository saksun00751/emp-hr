import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { listLeaveTypes } from "@/lib/leave";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET(request: Request) {
  try {
    await requireEmployeeApp(request);
    const data = await listLeaveTypes();
    return Response.json({ data });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
