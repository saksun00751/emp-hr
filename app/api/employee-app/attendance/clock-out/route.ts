import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { AttendanceError, clockOut } from "@/lib/attendance";
import { AttendancePhotoError } from "@/lib/attendance-photos";

export const runtime = "nodejs";

interface ClockOutBody {
  latitude?: number;
  longitude?: number;
  /** Optional: the `path` returned by POST /attendance/photos. */
  photo_path?: string | null;
  /** Required: an `id` from GET /attendance/worksites (may differ from the Clock In site). */
  worksite_id?: string | null;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let body: ClockOutBody;
    try {
      body = (await request.json()) as ClockOutBody;
    } catch {
      return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
    }

    if (
      typeof body.latitude !== "number" ||
      typeof body.longitude !== "number" ||
      body.latitude < -90 ||
      body.latitude > 90 ||
      body.longitude < -180 ||
      body.longitude > 180
    ) {
      return errorResponse(400, "invalid_request", "กรุณาระบุพิกัดตำแหน่งที่ถูกต้อง");
    }

    if (body.photo_path != null && typeof body.photo_path !== "string") {
      return errorResponse(400, "invalid_request", "photo_path ไม่ถูกต้อง");
    }

    if (body.worksite_id != null && typeof body.worksite_id !== "string") {
      return errorResponse(400, "invalid_request", "worksite_id ไม่ถูกต้อง");
    }

    const record = await clockOut(
      personId,
      { latitude: body.latitude, longitude: body.longitude },
      body.photo_path || null,
      body.worksite_id || null
    );
    return Response.json({ data: record });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof AttendanceError || error instanceof AttendancePhotoError) {
      return errorResponse(422, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
