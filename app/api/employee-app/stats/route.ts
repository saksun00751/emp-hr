import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { EmployeeStatsError, getEmployeeStats } from "@/lib/employee-stats";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const month = new URL(request.url).searchParams.get("month") ?? "";
    const data = await getEmployeeStats(personId, month);
    return Response.json({ data });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof EmployeeStatsError) {
      return errorResponse(400, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
