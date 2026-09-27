import { describe, expect, it } from "vitest";
import {
  listDashboardAttendance,
  loadDashboardExpenses,
  loadDashboardLeave,
  loadDashboardRepairs,
} from "@/lib/admin-dashboard";
import { ownerSession } from "./fuel-helpers";

describe("admin dashboard queries", () => {
  it("loads lightweight daily summaries for an owner", async () => {
    const { supabase } = await ownerSession();
    const day = "2026-09-25";
    const dayStart = "2026-09-24T17:00:00.000Z";

    const [attendance, leave, repairs, expenses] = await Promise.all([
      listDashboardAttendance(supabase, day, day),
      loadDashboardLeave(supabase, dayStart),
      loadDashboardRepairs(supabase, dayStart),
      loadDashboardExpenses(supabase, dayStart),
    ]);

    expect(attendance).toBeInstanceOf(Array);
    for (const queue of [leave, repairs, expenses]) {
      expect(queue.pendingCount).toBeGreaterThanOrEqual(0);
      expect(queue.todayCount).toBeGreaterThanOrEqual(0);
      expect(queue.pending.length).toBeLessThanOrEqual(4);
      expect(queue.today.length).toBeLessThanOrEqual(4);
    }
  });
});
