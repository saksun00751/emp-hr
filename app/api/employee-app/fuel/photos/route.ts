import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { signFuelAppPhoto, uploadFuelAppPhoto } from "@/lib/fuel/app-photos";
import { fuelErrorResponse, handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/**
 * Step 1 of recording a fuel issue: upload one evidence photo (multipart
 * field `photo`), then send the returned `path` in `photo_paths` to POST /issues.
 */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return fuelErrorResponse(400, "invalid_request", "กรุณาแนบรูปแบบ multipart/form-data");
    }
    const photo = form.get("photo");
    if (!(photo instanceof File) || photo.size === 0) {
      return fuelErrorResponse(400, "invalid_request", "กรุณาแนบรูปถ่าย");
    }

    const path = await uploadFuelAppPhoto(personId, photo);
    return Response.json({ data: { path, url: await signFuelAppPhoto(path) } }, { status: 201 });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
