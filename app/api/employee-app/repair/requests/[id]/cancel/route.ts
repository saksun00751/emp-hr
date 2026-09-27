import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { cancelMyRepair } from "@/lib/repairs";
import { handleRepairRouteError } from "@/lib/repair-route";

export const runtime = "nodejs";

/** Cancels the caller's own request while it is still "reported". */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const personId = await requireEmployeeApp(request);
    const { id } = await context.params;
    return Response.json({ data: await cancelMyRepair(personId, id) });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}
