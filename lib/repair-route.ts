import { EmployeeAppAuthError } from "./employee-app-auth";
import { RepairPhotoError } from "./repair-photos";
import { RepairError } from "./repairs";

export function repairErrorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Maps errors thrown by the repair services to the Employee App API's `{ error: { code, message } }` shape. */
export function handleRepairRouteError(error: unknown): Response {
  if (error instanceof EmployeeAppAuthError) return repairErrorResponse(401, error.code, error.message);
  if (error instanceof RepairPhotoError) return repairErrorResponse(422, error.code, error.message);
  if (error instanceof RepairError) {
    if (error.code === "not_found") return repairErrorResponse(404, error.code, error.message);
    return repairErrorResponse(error.code === "invalid_request" ? 400 : 422, error.code, error.message);
  }
  if (error instanceof SyntaxError) return repairErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  return repairErrorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
}
