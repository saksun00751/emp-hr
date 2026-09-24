import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listTransferSources } from "@/lib/fuel/app-transfers";
import { fuelErrorResponse, handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Depots the caller may take fuel from for `?depot_id=` (same fuel type, active, not itself). 403 `not_depot_keeper` unless they keep it. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const depotId = new URL(request.url).searchParams.get("depot_id") ?? "";
    if (!UUID_RE.test(depotId)) return fuelErrorResponse(400, "invalid_request", "depot_id ไม่ถูกต้อง");
    return Response.json({ data: await listTransferSources(personId, depotId.toLowerCase()) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
