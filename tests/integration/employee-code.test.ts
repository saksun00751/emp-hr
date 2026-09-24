import { describe, expect, it } from "vitest";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

/**
 * Regression: the employee code was `'VSC-' || lpad(seq, 3, '0')`, and lpad
 * TRUNCATES longer strings, so sequence 1000 became "VSC-100" and collided with
 * an existing code (employments_employee_code_key) once a company passed 999
 * employees. Real Supabase, no mocking, like the rest of tests/integration/.
 */
async function format(n: number): Promise<string> {
  const { data, error } = await createServiceRoleSupabaseClient().rpc("format_employee_code", { p_seq: n });
  if (error) throw error;
  return data as string;
}

describe("format_employee_code", () => {
  it("keeps the 3-digit zero-padded format up to 999", async () => {
    expect(await format(1)).toBe("VSC-001");
    expect(await format(42)).toBe("VSC-042");
    expect(await format(999)).toBe("VSC-999");
  });

  it("never truncates: 1000 and above use their full width", async () => {
    expect(await format(1000)).toBe("VSC-1000");
    expect(await format(1234)).toBe("VSC-1234");
    expect(await format(12345)).toBe("VSC-12345");
  });

  it("gives a distinct code for every number across the 999/1000 boundary", async () => {
    const codes = await Promise.all([997, 998, 999, 1000, 1001, 1002, 1099, 1100].map(format));
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("employments.employee_code trigger", () => {
  // One Person per employment and status "terminated": other suites (leave
  // balances, attendance) treat active employments as a shared roster, and a
  // Person with two active employments would even break their bulk upserts.
  async function seedEmployment(code?: string) {
    const admin = createServiceRoleSupabaseClient();
    const { data: person, error: personError } = await admin
      .from("people")
      .insert({ first_name: "รหัส", last_name: `ทดสอบ-${crypto.randomUUID().slice(0, 8)}` })
      .select("id")
      .single();
    if (personError || !person) throw personError ?? new Error("seed person failed");
    const employment = await admin
      .from("employments")
      .insert({ person_id: person.id, position: "ทดสอบ", start_date: "2026-01-01", status: "terminated", ...(code ? { employee_code: code } : {}) })
      .select("employee_code")
      .single();
    await admin.from("employments").delete().eq("person_id", person.id);
    await admin.from("people").delete().eq("id", person.id);
    return employment;
  }

  it("assigns a well-formed code when none is given", async () => {
    const auto = await seedEmployment();
    expect(auto.error).toBeNull();
    expect(auto.data?.employee_code).toMatch(/^VSC-\d{3,}$/);
  });

  it("keeps an explicit code", async () => {
    const explicit = await seedEmployment(`T-${crypto.randomUUID().slice(0, 8)}`);
    expect(explicit.data?.employee_code).toMatch(/^T-/);
  });
});
