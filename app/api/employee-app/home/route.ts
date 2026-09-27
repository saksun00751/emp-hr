import { requireEmployeeApp, EmployeeAppAuthError } from "@/lib/employee-app-auth";
import { getHistory, getTodayStatus } from "@/lib/attendance";
import { getProfile } from "@/lib/employee-profile";
import { currentBangkokMonth, listAppHistory, listAppVehicles } from "@/lib/fuel/app-issues";
import { listKeptDepots } from "@/lib/fuel/app-keepers";
import { getBalance, listRequests } from "@/lib/leave";
import { listForEmployee } from "@/lib/payslips";
import { listMyRepairs } from "@/lib/repairs";
import { listMyExpenses } from "@/lib/expenses";

export const runtime = "nodejs";

function errorResponse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

/** `YYYY-MM` → first and last day (`YYYY-MM-DD`) of that month. */
function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * Everything the app's Home screen needs in one round trip. Each section is loaded independently:
 * one that fails comes back `null` (the app keeps showing its previous value) instead of failing the screen.
 * Only an auth failure fails the whole request.
 */
export async function GET(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const month = currentBangkokMonth();

    const [profile, today, monthAttendance, leaveBalance, leaveRequests, payslips, fuel, vehicles, myDepots, repairRequests, expenseClaims] =
      await Promise.allSettled([
        getProfile(personId),
        getTodayStatus(personId),
        getHistory(personId, monthRange(month)),
        getBalance(personId),
        listRequests(personId),
        listForEmployee(personId),
        listAppHistory(personId, month),
        listAppVehicles(personId),
        listKeptDepots(personId),
        listMyRepairs(personId),
        listMyExpenses(personId),
      ]);
    const value = <T>(r: PromiseSettledResult<T>): T | null => (r.status === "fulfilled" ? r.value : null);

    const payslipList = value(payslips);
    const latestPayslip = payslipList?.length
      ? payslipList.reduce((a, b) => (b.payPeriod > a.payPeriod ? b : a))
      : null;

    return Response.json({
      data: {
        profile: value(profile),
        today: value(today),
        monthAttendance: value(monthAttendance),
        leaveBalance: value(leaveBalance),
        leaveRequests: value(leaveRequests),
        latestPayslip,
        fuel: value(fuel),
        // The caller's own vehicle as a 0/1-element list, so "none assigned" ([]) differs from "failed to load" (null).
        myVehicles: value(vehicles)?.filter((v) => v.isMine) ?? null,
        myDepots: value(myDepots),
        repairRequests: value(repairRequests),
        expenseClaims: value(expenseClaims),
      },
    });
  } catch (error) {
    if (error instanceof EmployeeAppAuthError) {
      return errorResponse(401, error.code, error.message);
    }
    return errorResponse(500, "internal_error", "เกิดข้อผิดพลาดภายในระบบ");
  }
}
