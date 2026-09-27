import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { listSelectableWorksites } from "@/lib/attendance";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * Active Worksites the Employee can choose at Clock In (Home Worksite first,
 * flagged `isHome`). The chosen `id` is sent as `worksite_id` to /clock-in.
 */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const sites = await listSelectableWorksites(personId);
    return Response.json({
      data: sites.map((s) => ({
        id: s.id,
        name: s.name,
        latitude: s.latitude,
        longitude: s.longitude,
        radiusM: s.radiusMeters,
        enforceRadius: s.enforceRadius,
        isHome: s.isHome,
      })),
    });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
