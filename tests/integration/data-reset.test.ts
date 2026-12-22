import { beforeAll, describe, expect, it } from "vitest";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { previewReset } from "@/lib/data-reset";
import { RESET_TARGETS } from "@/lib/data-reset-targets";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function signedIn(role: "owner" | "admin") {
  const service = createServiceRoleSupabaseClient();
  const username = `reset-${role}-${crypto.randomUUID().slice(0, 8)}`;
  const password = "reset-test-password-1";
  const { data, error } = await service.auth.admin.createUser({
    email: usernameToSyntheticEmail(username), password, email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("no user");
  const { error: profileError } = await service.from("profiles")
    .insert({ id: data.user.id, username, role, must_change_password: false });
  if (profileError) throw profileError;
  const client = createServerSupabaseClient();
  await signInWithUsername(username, password, client);
  return client;
}

// Every preview locks the rows it touches until it rolls back, so this never runs with the other integration files.
describe.skipIf(!process.env.RUN_RESET_TESTS)("data reset", () => {
  let owner: Awaited<ReturnType<typeof signedIn>>;
  let admin: Awaited<ReturnType<typeof signedIn>>;
  beforeAll(async () => {
    owner = await signedIn("owner");
    admin = await signedIn("admin");
  });

  // Goes through the API role, so this also proves every statement passes pg-safeupdate.
  it("previews every target for an Owner", async () => {
    for (const target of RESET_TARGETS) {
      const counts = await previewReset(owner, target.key);
      expect(Object.keys(counts).length, target.key).toBeGreaterThan(0);
    }
  }, 60_000);

  it("refuses an Admin and an anonymous caller", async () => {
    await expect(previewReset(admin, "supplies")).rejects.toThrow();
    const anon = await createServerSupabaseClient().rpc("reset_data", { p_target: "supplies", p_dry_run: true });
    expect(anon.error).not.toBeNull();
  });

  it("the supplies target clears the catalog and ledger; the employees target keeps the catalog", async () => {
    const supplies = await previewReset(owner, "supplies");
    for (const table of ["supply_requests", "supply_request_lines", "supply_movements", "supply_items", "supply_units", "supply_categories"]) {
      expect(supplies, table).toHaveProperty(table);
    }
    const employees = await previewReset(owner, "employees");
    expect(employees).toHaveProperty("supply_requests");
    expect(employees).toHaveProperty("supply_movements");
    expect(employees).not.toHaveProperty("supply_items");
    expect(employees).not.toHaveProperty("supply_categories");
  });
});
