import { describe, expect, it, vi } from "vitest";
import { getDownloadUrl, listForEmployee, upload } from "@/lib/payslips";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Integration tests: Payslips service layer. Real local Supabase, no
 * mocking, same convention as tests/integration/employees.test.ts.
 */

function uniqueUsername(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function seedOwnerClient() {
  const admin = createServiceRoleSupabaseClient();
  const username = uniqueUsername("owner");
  const password = "Owner-Password-1";
  const email = usernameToSyntheticEmail(username);
  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) {
    throw createUserError ?? new Error("Failed to create test Owner");
  }
  const { error: profileError } = await admin
    .from("profiles")
    .insert({ id: userData.user.id, username, role: "owner" });
  if (profileError) {
    throw profileError;
  }
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedPerson() {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: "พนักงาน" })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed Person");
  return data.id as string;
}

function makePdf(name = "payslip.pdf"): File {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], name, { type: "application/pdf" });
}

describe("upload", () => {
  it("lets an Owner upload a Payslip for an Employee", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();

    const payslip = await upload(ownerClient, personId, "2026-09-01", makePdf());

    expect(payslip.payPeriod).toBe("2026-09-01");
  });

  it("rejects a file that is neither PDF nor JPG/PNG", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const notAllowed = new File([new Uint8Array([1, 2, 3])], "payslip.txt", { type: "text/plain" });

    await expect(upload(ownerClient, personId, "2026-09-01", notAllowed)).rejects.toThrow();
  });

  it("accepts a JPG image payslip and records its type", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const image = new File([new Uint8Array([0xff, 0xd8, 0xff])], "slip.jpg", { type: "image/jpeg" });

    const payslip = await upload(ownerClient, personId, "2026-09-01", image);

    expect(payslip.fileType).toBe("image");
  });

  it("rejects an image larger than 1 MB", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const big = new File([new Uint8Array(1024 * 1024 + 1)], "big.png", { type: "image/png" });

    await expect(upload(ownerClient, personId, "2026-09-01", big)).rejects.toThrow();
  });

  it("replaces the existing Payslip when re-uploaded for the same pay period", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    await upload(ownerClient, personId, "2026-09-01", makePdf("first.pdf"));

    await upload(ownerClient, personId, "2026-09-01", makePdf("second.pdf"));

    const payslips = await listForEmployee(personId);
    expect(payslips).toHaveLength(1);
  });

  it("clears the sent status when the file is replaced", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const first = await upload(ownerClient, personId, "2026-09-01", makePdf("first.pdf"));
    await createServiceRoleSupabaseClient()
      .from("payslips")
      .update({ sent_at: new Date().toISOString(), send_error: "x" })
      .eq("id", first.id);

    await upload(ownerClient, personId, "2026-09-01", makePdf("second.pdf"));

    const { data } = await createServiceRoleSupabaseClient()
      .from("payslips")
      .select("sent_at, send_error, file_name")
      .eq("person_id", personId)
      .single();
    expect(data).toEqual({ sent_at: null, send_error: null, file_name: "second.pdf" });
  });

  it("does not push a LINE notification on upload (sending is a separate step)", async () => {
    const lineFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
    const realFetch = globalThis.fetch;
    // The Supabase client uses the global fetch too, so only LINE calls may be stubbed.
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).includes("api.line.me")
        ? lineFetch(input, init)
        : realFetch(input, init)
    );
    vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "1234567890");
    vi.stubEnv("LINE_LOGIN_CHANNEL_SECRET", "secret");
    vi.stubEnv("APP_PUBLIC_BASE_URL", "https://hr.example.com");
    vi.stubEnv("LINE_MESSAGING_ACCESS_TOKEN", "token");
    try {
      const ownerClient = await seedOwnerClient();
      const personId = await seedPerson();
      await createServiceRoleSupabaseClient()
        .from("line_links")
        .insert({ person_id: personId, line_user_id: `U${crypto.randomUUID().replace(/-/g, "")}` });

      await upload(ownerClient, personId, "2026-09-01", makePdf());

      expect(lineFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

describe("listForEmployee", () => {
  it("lists an Employee's Payslips, most recent pay period first", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    await upload(ownerClient, personId, "2026-08-01", makePdf());
    await upload(ownerClient, personId, "2026-09-01", makePdf());

    const payslips = await listForEmployee(personId);

    expect(payslips.map((p) => p.payPeriod)).toEqual(["2026-09-01", "2026-08-01"]);
  });

  it("returns an empty list for an Employee with no Payslips", async () => {
    const personId = await seedPerson();
    await expect(listForEmployee(personId)).resolves.toEqual([]);
  });

  it("never includes another Employee's Payslips", async () => {
    const ownerClient = await seedOwnerClient();
    const ownPersonId = await seedPerson();
    const otherPersonId = await seedPerson();
    await upload(ownerClient, ownPersonId, "2026-09-01", makePdf());
    await upload(ownerClient, otherPersonId, "2026-09-01", makePdf());

    const payslips = await listForEmployee(ownPersonId);

    expect(payslips).toHaveLength(1);
  });

  it("includes the file type so the app can show images", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    await upload(ownerClient, personId, "2026-09-01", makePdf());

    const [payslip] = await listForEmployee(personId);

    expect(payslip.fileType).toBe("pdf");
  });
});

describe("getDownloadUrl", () => {
  it("returns a usable signed URL for the Employee's own Payslip", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    const payslip = await upload(ownerClient, personId, "2026-09-01", makePdf());

    const url = await getDownloadUrl(personId, payslip.id);

    expect(url).toMatch(/^https?:\/\//);
  });

  it("returns null for a Payslip belonging to a different Employee", async () => {
    const ownerClient = await seedOwnerClient();
    const ownerPersonId = await seedPerson();
    const otherPersonId = await seedPerson();
    const payslip = await upload(ownerClient, ownerPersonId, "2026-09-01", makePdf());

    const url = await getDownloadUrl(otherPersonId, payslip.id);

    expect(url).toBeNull();
  });

  it("returns null for an unknown Payslip id", async () => {
    const personId = await seedPerson();
    await expect(getDownloadUrl(personId, crypto.randomUUID())).resolves.toBeNull();
  });
});
