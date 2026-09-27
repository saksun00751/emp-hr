import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listAppRepairVehicles } from "@/lib/repairs";
import { handleRepairRouteError } from "@/lib/repair-route";

export const runtime = "nodejs";

/** Active company vehicles for types with `requires_vehicle`; the caller's assigned vehicle first. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listAppRepairVehicles(personId) });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}
