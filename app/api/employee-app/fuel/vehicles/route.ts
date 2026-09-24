import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listAppVehicles } from "@/lib/fuel/app-issues";
import { handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/** Active vehicles for the picker; the caller's assigned vehicle first. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listAppVehicles(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
