import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { getDownloadUrl } from "@/lib/payslips";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const personId = await requireEmployeeApp(request);
    const { id } = await params;
    const url = await getDownloadUrl(personId, id);

    if (!url) {
      return errorResponse(404, "not_found", "ไม่พบสลิปเงินเดือนนี้");
    }

    return Response.json({ data: { url } });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
