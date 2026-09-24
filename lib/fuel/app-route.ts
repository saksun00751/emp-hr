import { EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { toAppFuelResponse } from "./app-errors";

export function fuelErrorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Shared catch block of the Employee App fuel route handlers. */
export function handleFuelRouteError(error: unknown): Response {
  if (error instanceof EmployeeAppAuthError) return fuelErrorResponse(401, error.code, error.message);
  const mapped = toAppFuelResponse(error);
  if (mapped) return fuelErrorResponse(mapped.status, mapped.code, mapped.message);
  return fuelErrorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
}
