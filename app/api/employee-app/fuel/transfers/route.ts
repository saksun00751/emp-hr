import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { createAppTransfer, listAppTransfers, parseCreateAppTransferBody } from "@/lib/fuel/app-transfers";
import { currentBangkokMonth } from "@/lib/fuel/app-issues";
import { fuelErrorResponse, handleFuelRouteError } from "@/lib/fuel/app-route";
import { isMonth } from "@/lib/fuel/dates";

export const runtime = "nodejs";

/** Transfers the caller recorded. `?month=YYYY-MM`, default the current Bangkok month. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const month = new URL(request.url).searchParams.get("month") ?? currentBangkokMonth();
    if (!isMonth(month)) return fuelErrorResponse(400, "invalid_request", "month ต้องอยู่ในรูปแบบ YYYY-MM");
    return Response.json({ data: await listAppTransfers(personId, month) });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}

/** Records a transfer into a depot the caller keeps (`to_depot_id`). 201 on create, 200 when `client_request_id` was already recorded. */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return fuelErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
    }

    const { record, created } = await createAppTransfer(personId, parseCreateAppTransferBody(body));
    return Response.json({ data: record }, { status: created ? 201 : 200 });
  } catch (error) {
    return handleFuelRouteError(error);
  }
}
