import { EmployeeAppAuthError } from "./employee-app-auth";
import { SupplyError } from "./supply-errors";

export function supplyErrorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Maps errors from the supply services to the Employee App API's `{ error: { code, message } }` shape. */
export function handleSupplyRouteError(error: unknown): Response {
  if (error instanceof EmployeeAppAuthError) return supplyErrorResponse(401, error.code, error.message);
  if (error instanceof SupplyError) {
    const status = error.code === "invalid_request" ? 400 : error.code === "not_found" ? 404 : 409;
    return supplyErrorResponse(status, error.code, error.message);
  }
  if (error instanceof SyntaxError) return supplyErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  return supplyErrorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
}
