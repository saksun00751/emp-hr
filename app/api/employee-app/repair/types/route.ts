import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listAppRepairTypes } from "@/lib/repairs";
import { handleRepairRouteError } from "@/lib/repair-route";

export const runtime = "nodejs";

/** Active Repair Types (admin-managed) for the app's picker, in the admin's order. */
export async function GET(request: Request) {
  try {
    await requireEmployeeApp(request);
    return Response.json({ data: await listAppRepairTypes() });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}
