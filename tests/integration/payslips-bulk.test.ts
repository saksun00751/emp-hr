import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushMessages } from "@/lib/line";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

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

function stubLineEnv() {
  vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "1234567890");
  vi.stubEnv("LINE_LOGIN_CHANNEL_SECRET", "secret");
  vi.stubEnv("APP_PUBLIC_BASE_URL", "https://hr.example.com");
  vi.stubEnv("LINE_MESSAGING_ACCESS_TOKEN", "token");
}

/** Records only the outbound LINE calls. */
let fetchMock: ReturnType<typeof vi.fn>;
const realFetch = globalThis.fetch;

beforeEach(() => {
  stubLineEnv();
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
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
