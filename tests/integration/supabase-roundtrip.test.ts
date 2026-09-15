import { describe, expect, it } from "vitest";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Ticket 01 proof test: no mocking of the Supabase client (per the spec's
 * Testing Decisions) — this hits a real local Supabase instance started
 * with `supabase start`, using the same client helper the app will use,
 * against the trivial `_health_check` table created purely to prove this
 * round-trip (see supabase/migrations/20260915052131_create_health_check_table.sql).
 *
 * Prerequisite: `supabase start` must be running locally, and `.env.local`
 * must be populated from `.env.local.example` with that instance's
 * connection details (see README.md).
 */
describe("Supabase local instance round-trip", () => {
  it("writes a row and reads it back", async () => {
    const supabase = createServerSupabaseClient();
    const note = `ticket-01-roundtrip-${crypto.randomUUID()}`;

    const { data: inserted, error: insertError } = await supabase
      .from("_health_check")
      .insert({ note })
      .select()
      .single();

    expect(insertError).toBeNull();
    expect(inserted).not.toBeNull();
    expect(inserted?.note).toBe(note);

    const { data: fetched, error: selectError } = await supabase
      .from("_health_check")
      .select("*")
      .eq("id", inserted!.id)
      .single();

    expect(selectError).toBeNull();
    expect(fetched?.note).toBe(note);
  });
});
