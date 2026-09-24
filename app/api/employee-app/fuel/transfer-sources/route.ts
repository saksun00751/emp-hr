import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listTransferSources } from "@/lib/fuel/app-transfers";
import { handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/** Depots the keeper may take fuel from (same fuel type, active, not their own). 403 `not_depot_keeper` otherwise. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listTransferSources(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
