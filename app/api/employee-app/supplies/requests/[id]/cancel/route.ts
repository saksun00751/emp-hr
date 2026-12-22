import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { cancelMySupply } from "@/lib/supplies-app";
import { handleSupplyRouteError } from "@/lib/supply-route";

export const runtime = "nodejs";

/** Cancels the caller's own request while it is still pending. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const personId = await requireEmployeeApp(request);
    const { id } = await context.params;
    return Response.json({ data: await cancelMySupply(personId, id) });
  } catch (error) {
    return handleSupplyRouteError(error);
  }
}
