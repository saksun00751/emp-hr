import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listMySupplies, submitSupply } from "@/lib/supplies-app";
import { SupplyError } from "@/lib/supply-errors";
import { handleSupplyRouteError } from "@/lib/supply-route";

export const runtime = "nodejs";

interface SubmitBody {
  lines?: unknown;
  reason?: unknown;
  client_request_id?: unknown;
}

/** The caller's own supply requests, newest first. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listMySupplies(personId) });
  } catch (error) {
    return handleSupplyRouteError(error);
  }
}

/** Submits a pending request. Stock is not reserved; it is deducted when back office approves. */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const body = (await request.json()) as SubmitBody | null;
    if (!body || typeof body !== "object") throw new SupplyError("invalid_request", "กรุณากรอกข้อมูลการเบิกให้ครบถ้วน");
    const data = await submitSupply(personId, { lines: body.lines, reason: body.reason, clientRequestId: body.client_request_id });
    return Response.json({ data }, { status: 201 });
  } catch (error) {
    return handleSupplyRouteError(error);
  }
}
