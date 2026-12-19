import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { LeaveError, listRequests, submitRequest } from "@/lib/leave";

export const runtime = "nodejs";

interface SubmitBody {
  leave_type_id?: string;
  start_date?: string;
  end_date?: string;
  /** "full" (default), "am" or "pm". */
  day_part?: string;
  reason?: string;
}

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const data = await listRequests(personId);
    return Response.json({ data });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}

export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    const contentType = request.headers.get("content-type") ?? "";
    let body: SubmitBody;
    let attachmentFile: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      attachmentFile = form.get("attachment") instanceof File ? (form.get("attachment") as File) : null;
      body = {
        leave_type_id: String(form.get("leave_type_id") ?? ""),
        start_date: String(form.get("start_date") ?? ""),
        end_date: String(form.get("end_date") ?? ""),
        day_part: String(form.get("day_part") ?? ""),
        reason: String(form.get("reason") ?? ""),
      };
    } else {
      body = (await request.json()) as SubmitBody;
    }

    if (!body.leave_type_id || !body.start_date || !body.end_date || !body.reason) {
      return errorResponse(400, "invalid_request", "กรุณากรอกข้อมูลคำขอลาให้ครบถ้วน");
    }

    const dayPart = body.day_part || "full";
    if (dayPart !== "full" && dayPart !== "am" && dayPart !== "pm") {
      return errorResponse(400, "invalid_request", "day_part ต้องเป็น full, am หรือ pm");
    }

    const data = await submitRequest(personId, {
      leaveTypeId: body.leave_type_id,
      startDate: body.start_date,
      endDate: body.end_date,
      dayPart,
      reason: body.reason,
      attachmentFile,
    });

    return Response.json({ data }, { status: 201 });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof LeaveError) {
      return errorResponse(422, error.code, error.message);
    }
    if (error instanceof SyntaxError) {
      return errorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
