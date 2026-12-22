import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { getSupplyCatalog } from "@/lib/supplies-app";
import { handleSupplyRouteError } from "@/lib/supply-route";

export const runtime = "nodejs";

/** Active supply categories with active items and current stock. Read-only: employees never write the catalog. */
export async function GET(request: Request) {
  try {
    await requireEmployeeApp(request);
    return Response.json({ data: await getSupplyCatalog() });
  } catch (error) {
    return handleSupplyRouteError(error);
  }
}
