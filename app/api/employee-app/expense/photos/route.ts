import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { signedExpensePhotoUrls, uploadExpensePhoto } from "@/lib/expense-photos";
import { handleExpenseRouteError, expenseErrorResponse } from "@/lib/expense-route";

export const runtime = "nodejs";

/**
 * Step 1 of an expense claim: upload one photo (multipart field `photo`), get
 * its `path`, then send the paths as `photo_paths` to POST /expense/claims.
 */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return expenseErrorResponse(400, "invalid_request", "กรุณาแนบรูปแบบ multipart/form-data");
    }
    const photo = form.get("photo");
    if (!(photo instanceof File) || photo.size === 0) {
      return expenseErrorResponse(400, "invalid_request", "กรุณาแนบรูปหลักฐาน");
    }

    const path = await uploadExpensePhoto(personId, photo);
    const url = (await signedExpensePhotoUrls([path])).get(path) ?? null;
    return Response.json({ data: { path, url } }, { status: 201 });
  } catch (error) {
    return handleExpenseRouteError(error);
  }
}
