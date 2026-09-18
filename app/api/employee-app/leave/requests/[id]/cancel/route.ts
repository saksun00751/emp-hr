import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { LeaveError, cancelRequest } from "@/lib/leave";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const personId = await requireEmployeeApp(request);
    const { id } = await params;
    const data = await cancelRequest(personId, id);
    return Response.json({ data });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof LeaveError) {
      return errorResponse(422, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
