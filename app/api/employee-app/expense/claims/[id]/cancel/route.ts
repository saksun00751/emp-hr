import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { cancelMyExpense } from "@/lib/expenses";
import { handleExpenseRouteError } from "@/lib/expense-route";

export const runtime = "nodejs";

/** Cancels the caller's own claim while it is still "pending". */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const personId = await requireEmployeeApp(request);
    const { id } = await context.params;
    return Response.json({ data: await cancelMyExpense(personId, id) });
  } catch (error) {
    return handleExpenseRouteError(error);
  }
}
