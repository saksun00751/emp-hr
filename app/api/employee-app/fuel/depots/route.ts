import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listAppDepots } from "@/lib/fuel/app-issues";
import { handleFuelRouteError } from "@/lib/fuel/app-route";

export const runtime = "nodejs";

/** Active depots for the picker. */
export async function GET(request: Request) {
  try {
    await requireEmployeeApp(request);
    return Response.json({ data: await listAppDepots() });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
