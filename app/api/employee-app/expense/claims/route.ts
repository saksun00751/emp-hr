import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { listMyExpenses, submitExpense } from "@/lib/expenses";
import { handleExpenseRouteError, expenseErrorResponse } from "@/lib/expense-route";

export const runtime = "nodejs";

interface SubmitBody {
  category_id?: string;
  expense_date?: string | null;
  amount?: string | number | null;
  description?: string;
  photo_paths?: string[];
  client_request_id?: string | null;
}

/** The caller's own expense claims, newest first. */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    return Response.json({ data: await listMyExpenses(personId) });
  } catch (error) {
    return handleExpenseRouteError(error);
  }
}

/** Saves an expense claim (reimbursement of money already spent); needs at least one photo path from POST /expense/photos. */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const body = (await request.json()) as SubmitBody;
    if (!body || typeof body !== "object") {
      return expenseErrorResponse(400, "invalid_request", "กรุณากรอกข้อมูลการเบิกให้ครบถ้วน");
    }
    if (body.photo_paths != null && !(Array.isArray(body.photo_paths) && body.photo_paths.every((p) => typeof p === "string"))) {
      return expenseErrorResponse(400, "invalid_request", "photo_paths ไม่ถูกต้อง");
    }

    const data = await submitExpense(personId, {
      categoryId: String(body.category_id ?? ""),
      expenseDate: body.expense_date ?? null,
      amount: body.amount ?? null,
      description: String(body.description ?? ""),
      photoPaths: body.photo_paths ?? [],
      clientRequestId: body.client_request_id ?? null,
    });
    return Response.json({ data }, { status: 201 });
  } catch (error) {
    return handleExpenseRouteError(error);
  }
}
