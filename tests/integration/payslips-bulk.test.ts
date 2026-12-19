import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushMessages } from "@/lib/line";
import { deleteFor, listForPeriod, sendOne, upload } from "@/lib/payslips";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Integration tests for bulk payslip sending. Real local Supabase; only the
 * outbound LINE HTTP call is stubbed. Same convention as payslips.test.ts.
 */

async function seedPerson(lastName = "พนักงาน") {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("people")
    .insert({ first_name: "ทดสอบ", last_name: lastName })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("Failed to seed Person");
  return data.id as string;
}

async function linkLine(personId: string, notifyEnabled = true) {
  const { error } = await createServiceRoleSupabaseClient().from("line_links").insert({
    person_id: personId,
    line_user_id: `U${crypto.randomUUID().replace(/-/g, "")}`,
    notify_enabled: notifyEnabled,
  });
  if (error) throw error;
}

async function seedOwnerClient() {
  const admin = createServiceRoleSupabaseClient();
  const username = `owner-${crypto.randomUUID().slice(0, 8)}`;
  const password = "Owner-Password-1";
  const { data: userData, error } = await admin.auth.admin.createUser({
    email: usernameToSyntheticEmail(username),
    password,
    email_confirm: true,
  });
  if (error || !userData.user) throw error ?? new Error("Failed to create test Owner");
  const { error: profileError } = await admin.from("profiles").insert({ id: userData.user.id, username, role: "owner" });
  if (profileError) throw profileError;
  const supabase = createServerSupabaseClient();
  await signInWithUsername(username, password, supabase);
  return supabase;
}

async function seedEmployee(status: string, lastName: string) {
  const personId = await seedPerson(lastName);
  const { error } = await createServiceRoleSupabaseClient()
    .from("employments")
    .insert({ person_id: personId, position: "ทดสอบ", start_date: "2026-01-01", status });
  if (error) throw error;
  return personId;
}

const pdf = () => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "slip.pdf", { type: "application/pdf" });
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "slip.png", { type: "image/png" });

function stubLineEnv() {
  vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "1234567890");
  vi.stubEnv("LINE_LOGIN_CHANNEL_SECRET", "secret");
  vi.stubEnv("APP_PUBLIC_BASE_URL", "https://hr.example.com");
  vi.stubEnv("LINE_MESSAGING_ACCESS_TOKEN", "token");
}

/** Records only the outbound LINE calls. */
const makeFetchMock = () =>
  vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
let fetchMock: ReturnType<typeof makeFetchMock>;
const realFetch = globalThis.fetch;

beforeEach(() => {
  stubLineEnv();
  fetchMock = makeFetchMock();
  // The Supabase client uses the global fetch too, so only LINE calls may be stubbed.
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).startsWith("https://api.line.me/")
      ? fetchMock(input, init)
      : realFetch(input, init)
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("pushMessages", () => {
  it("skips an employee who has not linked LINE", async () => {
    const personId = await seedPerson();
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "skipped", reason: "ยังไม่เชื่อม LINE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips an employee who turned notifications off", async () => {
    const personId = await seedPerson();
    await linkLine(personId, false);
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "skipped", reason: "พนักงานปิดการแจ้งเตือน LINE" });
  });

  it("skips when the Messaging API token is not configured", async () => {
    vi.stubEnv("LINE_MESSAGING_ACCESS_TOKEN", "");
    const personId = await seedPerson();
    await linkLine(personId);
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "skipped", reason: "ยังไม่ได้ตั้งค่า LINE สำหรับส่งข้อความ" });
  });

  it("pushes the messages and reports sent", async () => {
    const personId = await seedPerson();
    await linkLine(personId);
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "sent" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.line.me/v2/bot/message/push");
    expect(JSON.parse((init as RequestInit).body as string).messages).toEqual([{ type: "text", text: "hi" }]);
  });

  it("reports failed with the LINE status when LINE rejects the push", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 400 }));
    const personId = await seedPerson();
    await linkLine(personId);
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "failed", reason: "LINE ตอบกลับข้อผิดพลาด (400)" });
  });

  it("reports failed when the network call throws", async () => {
    fetchMock.mockRejectedValueOnce(new Error("boom"));
    const personId = await seedPerson();
    await linkLine(personId);
    const result = await pushMessages(personId, [{ type: "text", text: "hi" }]);
    expect(result).toEqual({ status: "failed", reason: "ส่งข้อความไป LINE ไม่สำเร็จ" });
  });
});

describe("listForPeriod", () => {
  it("lists probation and active employees only, with payslip and LINE status", async () => {
    const ownerClient = await seedOwnerClient();
    const suffix = crypto.randomUUID().slice(0, 8);
    const active = await seedEmployee("active", `A-${suffix}`);
    const probation = await seedEmployee("probation", `P-${suffix}`);
    const terminated = await seedEmployee("terminated", `T-${suffix}`);
    await linkLine(active);
    await upload(ownerClient, active, "2026-09-01", pdf());

    const rows = await listForPeriod(ownerClient, "2026-09-01");
    const byId = new Map(rows.map((row) => [row.personId, row]));

    expect(byId.has(terminated)).toBe(false);
    expect(byId.get(probation)?.payslip).toBeNull();
    expect(byId.get(probation)?.lineLinked).toBe(false);
    expect(byId.get(active)?.lineLinked).toBe(true);
    expect(byId.get(active)?.payslip?.fileType).toBe("pdf");
    expect(byId.get(active)?.payslip?.sentAt).toBeNull();
  });

  it("only shows payslips of the requested month", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", `M-${crypto.randomUUID().slice(0, 8)}`);
    await upload(ownerClient, personId, "2026-08-01", pdf());

    const rows = await listForPeriod(ownerClient, "2026-09-01");

    expect(rows.find((row) => row.personId === personId)?.payslip).toBeNull();
  });
});

describe("sendOne", () => {
  it("sends a PDF as a card with a link button and records sent_at", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "S1");
    await linkLine(personId);
    await upload(ownerClient, personId, "2026-09-01", pdf());

    const result = await sendOne(ownerClient, personId, "2026-09-01");

    expect(result).toEqual({ status: "sent" });
    const body = JSON.parse((fetchMock.mock.calls.at(-1)![1] as RequestInit).body as string);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].altText).toContain("กันยายน 2569");
    expect(body.messages[0].contents.footer.contents[0].action.uri).toMatch(/https?:\/\//);
    const { data } = await createServiceRoleSupabaseClient().from("payslips").select("sent_at, send_error").eq("person_id", personId).single();
    expect(data?.sent_at).not.toBeNull();
    expect(data?.send_error).toBeNull();
  });

  it("sends an image as a text message plus an image message", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "S2");
    await linkLine(personId);
    await upload(ownerClient, personId, "2026-09-01", png());

    await sendOne(ownerClient, personId, "2026-09-01");

    const body = JSON.parse((fetchMock.mock.calls.at(-1)![1] as RequestInit).body as string);
    expect(body.messages.map((m: { type: string }) => m.type)).toEqual(["text", "image"]);
  });

  it("records the reason and leaves sent_at empty when the employee has no LINE", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "S3");
    await upload(ownerClient, personId, "2026-09-01", pdf());

    const result = await sendOne(ownerClient, personId, "2026-09-01");

    expect(result).toEqual({ status: "skipped", reason: "ยังไม่เชื่อม LINE" });
    const { data } = await createServiceRoleSupabaseClient().from("payslips").select("sent_at, send_error").eq("person_id", personId).single();
    expect(data).toEqual({ sent_at: null, send_error: "ยังไม่เชื่อม LINE" });
  });

  it("fails without a payslip file", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "S4");
    await expect(sendOne(ownerClient, personId, "2026-09-01")).resolves.toEqual({
      status: "failed",
      reason: "ยังไม่ได้แนบไฟล์สลิปเงินเดือน",
    });
  });
});

describe("deleteFor", () => {
  it("removes the payslip row", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "D1");
    await upload(ownerClient, personId, "2026-09-01", pdf());

    await deleteFor(ownerClient, personId, "2026-09-01");

    const { data } = await createServiceRoleSupabaseClient().from("payslips").select("id").eq("person_id", personId);
    expect(data).toEqual([]);
  });
});
