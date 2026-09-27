import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { AttendancePhotoError, signedPhotoUrl, uploadAttendancePhoto } from "@/lib/attendance-photos";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * Step 1 of a photo Clock In/Out: upload the photo (multipart field
 * `photo`), get back its `path`, then send that as `photo_path` to
 * /clock-in or /clock-out. `url` is a short-lived signed URL for preview.
 */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return errorResponse(400, "invalid_request", "กรุณาแนบรูปแบบ multipart/form-data");
    }
    const photo = form.get("photo");
    if (!(photo instanceof File) || photo.size === 0) {
      return errorResponse(400, "invalid_request", "กรุณาแนบรูปถ่าย");
    }

    const path = await uploadAttendancePhoto(personId, photo);
    return Response.json({ data: { path, url: await signedPhotoUrl(path) } }, { status: 201 });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof AttendancePhotoError) {
      return errorResponse(422, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
