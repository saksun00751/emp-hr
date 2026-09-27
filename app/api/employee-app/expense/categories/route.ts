import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listAppExpenseCategories } from "@/lib/expenses";
import { handleExpenseRouteError } from "@/lib/expense-route";

export const runtime = "nodejs";

/** Active Expense Categories (admin-managed) for the app's picker, in the admin's order. */
export async function GET(request: Request) {
  try {
    await requireEmployeeApp(request);
    return Response.json({ data: await listAppExpenseCategories() });
  } catch (error) {
    return handleExpenseRouteError(error);
  }
}
