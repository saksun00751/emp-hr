import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { getStatus, setNotifyEnabled, unlink } from "@/lib/line";
import { handleLineRouteError, lineErrorResponse } from "@/lib/line-route";

export const runtime = "nodejs";

/** Whether the caller linked LINE (and whether the server can link at all). */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await getStatus(personId) });
  } catch (error) {
    return handleLineRouteError(error);
  }
}

/** Body `{ "notifyEnabled": boolean }`: turns LINE notifications on or off for a linked account. */
export async function PATCH(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    let body: { notifyEnabled?: unknown };
    try {
      body = (await request.json()) as { notifyEnabled?: unknown };
    } catch {
      return lineErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
    }
    if (typeof body.notifyEnabled !== "boolean") return lineErrorResponse(400, "invalid_request", "notifyEnabled ต้องเป็น true หรือ false");
    await setNotifyEnabled(personId, body.notifyEnabled);
    return Response.json({ data: await getStatus(personId) });
  } catch (error) {
    return handleLineRouteError(error);
  }
}

/** Unlinks the caller's LINE account (idempotent). */
export async function DELETE(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    await unlink(personId);
    return Response.json({ data: await getStatus(personId) });
  } catch (error) {
    return handleLineRouteError(error);
  }
}
