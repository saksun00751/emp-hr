import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { getKeeperContext } from "@/lib/fuel/app-transfers";
import { handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/** The vehicle the caller holds that backs a depot, and that depot. `data: null` when the caller is not a keeper. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await getKeeperContext(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
