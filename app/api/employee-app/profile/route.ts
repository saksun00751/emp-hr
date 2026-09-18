import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import {
  EmployeeProfileValidationError,
  getProfile,
  updateSelfEditable,
  type UpdateSelfEditableInput,
} from "@/lib/employee-profile";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const profile = await getProfile(personId);

    if (!profile) {
      return errorResponse(404, "not_found", "ไม่พบข้อมูลพนักงาน");
    }

    return Response.json({ data: profile });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}

export async function PATCH(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    const form = await request.formData();
    const ADDRESS_FIELDS = [
      "addressHouseNumber",
      "addressRoad",
      "addressSoi",
      "addressTambon",
      "addressAmphoe",
      "addressProvince",
      "addressPostalCode",
    ] as const;

    // Only set a key on `input` when the form actually included it — the
    // `key in input` check in lib/employee-profile.ts's updateSelfEditable
    // is how a field that wasn't sent stays untouched rather than getting
    // wiped to null.
    const input: UpdateSelfEditableInput = {};
    for (const field of ADDRESS_FIELDS) {
      if (form.has(field)) {
        input[field] = form.get(field)?.toString() || null;
      }
    }

    // Every other field — name, position, department, status, phone/login
    // credential — is simply never read from `form` here, so there is no
    // way for a request body to influence them regardless of what a
    // client sends.
    const emergencyContactName = form.get("emergencyContactName")?.toString();
    const emergencyContactPhone = form.get("emergencyContactPhone")?.toString();
    if (emergencyContactName !== undefined || emergencyContactPhone !== undefined) {
      input.emergencyContact = {
        name: emergencyContactName ?? "",
        phone: emergencyContactPhone ?? "",
        relationship: form.get("emergencyContactRelationship")?.toString() ?? null,
        email: form.get("emergencyContactEmail")?.toString() ?? null,
      };
    }

    const avatarFile = form.get("avatar");
    if (avatarFile instanceof File && avatarFile.size > 0) {
      input.avatarFile = avatarFile;
    }

    const profile = await updateSelfEditable(personId, input);
    return Response.json({ data: profile });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    if (error instanceof EmployeeProfileValidationError) {
      return Response.json(
        { error: { code: error.code, field: error.field, message: error.message } },
        { status: 400 }
      );
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
