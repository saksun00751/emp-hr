import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { signedRepairPhotoUrls, uploadRepairPhoto } from "@/lib/repair-photos";
import { handleRepairRouteError, repairErrorResponse } from "@/lib/repair-route";

export const runtime = "nodejs";

/**
 * Step 1 of a repair report: upload one photo (multipart field `photo`), get
 * its `path`, then send the paths as `photo_paths` to POST /repair/requests.
 */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return repairErrorResponse(400, "invalid_request", "กรุณาแนบรูปแบบ multipart/form-data");
    }
    const photo = form.get("photo");
    if (!(photo instanceof File) || photo.size === 0) {
      return repairErrorResponse(400, "invalid_request", "กรุณาแนบรูปถ่าย");
    }

    const path = await uploadRepairPhoto(personId, photo);
    const url = (await signedRepairPhotoUrls([path])).get(path) ?? null;
    return Response.json({ data: { path, url } }, { status: 201 });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}
