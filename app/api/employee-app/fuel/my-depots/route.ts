import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listKeptDepots } from "@/lib/fuel/app-keepers";
import { handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/** Active depots the caller keeps (empty when none: the app hides the depot menu). */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listKeptDepots(personId) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
