import { EmployeeAppAuthError } from "./employee-app-auth";
import { ExpensePhotoError } from "./expense-photos";
import { ExpenseError } from "./expenses";

export function expenseErrorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** Maps errors thrown by the expense services to the Employee App API's `{ error: { code, message } }` shape. */
export function handleExpenseRouteError(error: unknown): Response {
  if (error instanceof EmployeeAppAuthError) return expenseErrorResponse(401, error.code, error.message);
  if (error instanceof ExpensePhotoError) return expenseErrorResponse(422, error.code, error.message);
  if (error instanceof ExpenseError) {
    if (error.code === "not_found") return expenseErrorResponse(404, error.code, error.message);
    return expenseErrorResponse(error.code === "invalid_request" ? 400 : 422, error.code, error.message);
  }
  if (error instanceof SyntaxError) return expenseErrorResponse(400, "invalid_json", "รูปแบบ JSON ไม่ถูกต้อง");
  return expenseErrorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
}
