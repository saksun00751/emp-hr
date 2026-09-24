import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { handleFuelRouteError } from "@/lib/fuel/app-route";
import { getMyVehicle } from "@/lib/my-vehicle";

export const runtime = "nodejs";

/** The caller's assigned vehicle with odometer and repair history; `{ data: null }` when none is assigned. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await getMyVehicle(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
