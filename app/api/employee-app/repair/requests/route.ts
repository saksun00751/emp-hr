import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listMyRepairs, submitRepair } from "@/lib/repairs";
import { handleRepairRouteError, repairErrorResponse } from "@/lib/repair-route";

export const runtime = "nodejs";

interface SubmitBody {
  repair_type_id?: string;
  vehicle_id?: string | null;
  item_name?: string | null;
  repair_date?: string | null;
  cost?: string | number | null;
  description?: string;
  photo_paths?: string[];
  client_request_id?: string | null;
}

/** The caller's own repair requests, newest first. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listMyRepairs(personId) });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const body = (await request.json()) as SubmitBody;
    if (!body || typeof body !== "object") {
      return repairErrorResponse(400, "invalid_request", "กรุณากรอกข้อมูลแจ้งซ่อมให้ครบถ้วน");
    }
    if (body.photo_paths != null && !(Array.isArray(body.photo_paths) && body.photo_paths.every((p) => typeof p === "string"))) {
      return repairErrorResponse(400, "invalid_request", "photo_paths ไม่ถูกต้อง");
    }

    const data = await submitRepair(personId, {
      repairTypeId: String(body.repair_type_id ?? ""),
      vehicleId: body.vehicle_id ?? null,
      itemName: body.item_name ?? null,
      repairDate: body.repair_date ?? null,
      cost: body.cost ?? null,
      description: String(body.description ?? ""),
      photoPaths: body.photo_paths ?? [],
      clientRequestId: body.client_request_id ?? null,
    });
    return Response.json({ data }, { status: 201 });
  } catch (error) {
    return handleRepairRouteError(error);
  }
}
