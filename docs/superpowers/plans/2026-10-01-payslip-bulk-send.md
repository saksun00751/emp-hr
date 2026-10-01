# Payslip Bulk Upload & LINE Send Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an admin page `/admin/payslips` where an admin picks a month, attaches a PDF/image payslip per active employee, then sends all of them over LINE in a per-employee loop.

**Architecture:** Extend the existing `payslips` table/bucket and `lib/payslips.ts` (upload no longer auto-notifies; adds list-for-period, delete, preview, send-one). A new `pushMessages` in `lib/line.ts` returns a result instead of swallowing errors. Pure helpers (period label, message building, eligibility) live in `lib/payslip-send.ts`. The page is a server component plus one client component that runs the send loop by calling a server action once per employee.

**Tech Stack:** Next.js 16 (app router, server actions), Supabase (Postgres + Storage), LINE Messaging API push, Vitest (unit + integration against local Supabase), Tailwind/shadcn UI.

**Spec:** `docs/superpowers/specs/2026-10-01-payslip-bulk-send-design.md`

**Deviations from the spec (decided while planning):**
- Image files are capped at **1 MB** (PDF stays 10 MB). LINE's image message `previewImageUrl` must be ≤ 1 MB and we reuse one URL for both original and preview.
- "Active employee" = employment status `probation` or `active` (excludes `suspended`, `terminated`).
- The month picker is the native `<input type="month">` (same as the existing payslip form in the employee dialog), not the day-based `date-picker.tsx`.
- Signed URLs for sent payslips live 7 days (both PDF links and image URLs), so images in the chat stop loading after 7 days.

**Before starting:** local Supabase must be running (`npm run supabase:start`) and `.env.test.local` must point to it. Read `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md` if the config change in Task 1 behaves unexpectedly (AGENTS.md: this Next.js has breaking changes).

---

## File Structure

| File | Responsibility |
|---|---|
| `supabase/migrations/20261003090000_payslip_bulk_send.sql` (create) | New `payslips` columns, bucket MIME types |
| `next.config.ts` (modify) | Raise server-action body limit so 10 MB uploads work |
| `lib/payslip-send.ts` (create) | Pure helpers: `normalizePayPeriod`, `payPeriodLabel`, `buildPayslipMessages`, `isSendable`, `isFailed` |
| `lib/payslip-storage.ts` (modify) | Accept PDF/JPEG/PNG, per-type size limit, return file metadata |
| `lib/line.ts` (modify) | Add `pushMessages` returning `PushResult` |
| `lib/payslips.ts` (modify) | upload w/o notify + metadata; `listForPeriod`, `deleteFor`, `getPreviewUrl`, `sendOne`; employee list gets `fileType` |
| `app/admin/payslips/actions.ts` (create) | Server actions: upload, delete, preview, send-one |
| `app/admin/payslips/page.tsx` (create) | Server component: permission check, load rows |
| `app/admin/payslips/payslip-manager.tsx` (create) | Client component: month input, rows, attach, send loop |
| `app/admin/layout.tsx` (modify) | Sidebar link |
| `app/admin/employees/edit-employee-dialog.tsx` (modify) | Accept images in the old upload form + text |
| `tests/unit/payslip-send.test.ts` (create) | Unit tests for pure helpers |
| `tests/integration/payslips.test.ts` (modify) | Update non-PDF test, add image/reset tests |
| `tests/integration/payslips-bulk.test.ts` (create) | `listForPeriod`, `sendOne`, `deleteFor` integration tests |

---

### Task 1: Migration and server-action body limit

**Files:**
- Create: `supabase/migrations/20261003090000_payslip_bulk_send.sql`
- Modify: `next.config.ts`

- [ ] **Step 1: Write the migration**

```sql
-- Payslip bulk upload & LINE send: payslips may now be images as well as PDFs,
-- and each row records whether/when it was sent over LINE.

alter table public.payslips
  add column file_type text not null default 'pdf' check (file_type in ('pdf', 'image')),
  add column file_mime text,
  add column file_name text,
  add column sent_at timestamptz,
  add column send_error text;

update storage.buckets
set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png']
where id = 'payslips';
```

- [ ] **Step 2: Apply it to the local database**

Run: `npx supabase migration up --local`
Expected: output lists `20261003090000_payslip_bulk_send.sql` as applied, no error.

- [ ] **Step 3: Raise the server action body limit**

Replace `next.config.ts` with:

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Payslip uploads go through a server action; PDFs may be up to 10 MB
      // (+ multipart overhead). The default limit is 1 MB.
      bodySizeLimit: "11mb",
    },
  },
};

export default nextConfig;
```

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20261003090000_payslip_bulk_send.sql next.config.ts
git commit -m "feat(payslips): schema for image payslips and send status

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 2: Pure helpers (`lib/payslip-send.ts`)

**Files:**
- Create: `lib/payslip-send.ts`
- Test: `tests/unit/payslip-send.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import {
  buildPayslipMessages,
  isFailed,
  isSendable,
  normalizePayPeriod,
  payPeriodLabel,
} from "@/lib/payslip-send";

describe("normalizePayPeriod", () => {
  it("turns a month input value into the first day of the month", () => {
    expect(normalizePayPeriod("2026-09")).toBe("2026-09-01");
  });
  it("keeps an already-normalized value", () => {
    expect(normalizePayPeriod("2026-09-01")).toBe("2026-09-01");
  });
  it("rejects invalid values", () => {
    expect(() => normalizePayPeriod("2026-13")).toThrow();
    expect(() => normalizePayPeriod("2026-09-15")).toThrow();
    expect(() => normalizePayPeriod("")).toThrow();
  });
});

describe("payPeriodLabel", () => {
  it("formats as Thai month name and Buddhist year", () => {
    expect(payPeriodLabel("2026-09-01")).toBe("กันยายน 2569");
    expect(payPeriodLabel("2026-01")).toBe("มกราคม 2569");
  });
});

describe("buildPayslipMessages", () => {
  it("sends an image payslip as a text line plus an image message", () => {
    const messages = buildPayslipMessages("image", "กันยายน 2569", "https://x.test/a.png");
    expect(messages).toEqual([
      { type: "text", text: "สลิปเงินเดือนงวด กันยายน 2569" },
      { type: "image", originalContentUrl: "https://x.test/a.png", previewImageUrl: "https://x.test/a.png" },
    ]);
  });
  it("sends a PDF payslip as one text message containing the link", () => {
    const messages = buildPayslipMessages("pdf", "กันยายน 2569", "https://x.test/a.pdf");
    expect(messages).toHaveLength(1);
    expect(messages[0].type).toBe("text");
    expect((messages[0] as { text: string }).text).toContain("https://x.test/a.pdf");
    expect((messages[0] as { text: string }).text).toContain("กันยายน 2569");
  });
});

describe("isSendable / isFailed", () => {
  const unsent = { id: "p", fileType: "pdf" as const, fileName: "a.pdf", sentAt: null, sendError: null };
  it("is sendable when a file is attached and not yet sent", () => {
    expect(isSendable({ payslip: unsent })).toBe(true);
  });
  it("is not sendable without a file or once sent", () => {
    expect(isSendable({ payslip: null })).toBe(false);
    expect(isSendable({ payslip: { ...unsent, sentAt: "2026-10-01T00:00:00Z" } })).toBe(false);
  });
  it("is failed when unsent with a send error", () => {
    expect(isFailed({ payslip: { ...unsent, sendError: "ยังไม่เชื่อม LINE" } })).toBe(true);
    expect(isFailed({ payslip: unsent })).toBe(false);
    expect(isFailed({ payslip: null })).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/unit/payslip-send.test.ts`
Expected: FAIL — cannot resolve `@/lib/payslip-send`.

- [ ] **Step 3: Implement**

```ts
/**
 * Pure helpers for sending payslips over LINE: no I/O, unit-tested in
 * tests/unit/payslip-send.test.ts. The I/O side lives in lib/payslips.ts.
 */

export type PayslipFileType = "pdf" | "image";

/** Signed links in sent messages stay valid this long (7 days). */
export const PAYSLIP_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

/** "2026-09" or "2026-09-01" -> "2026-09-01" (pay_period is always the first day of the month). */
export function normalizePayPeriod(value: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])(?:-01)?$/.exec(value);
  if (!match) throw new Error("เดือนของสลิปเงินเดือนไม่ถูกต้อง");
  return `${match[1]}-${match[2]}-01`;
}

/** "2026-09-01" -> "กันยายน 2569". */
export function payPeriodLabel(value: string): string {
  const [year, month] = normalizePayPeriod(value).split("-");
  return `${THAI_MONTHS[Number(month) - 1]} ${Number(year) + 543}`;
}

export type LineMessage =
  | { type: "text"; text: string }
  | { type: "image"; originalContentUrl: string; previewImageUrl: string };

/** LINE cannot push PDF files, so a PDF goes as a download link; an image goes as a real image message. */
export function buildPayslipMessages(fileType: PayslipFileType, label: string, url: string): LineMessage[] {
  const title = `สลิปเงินเดือนงวด ${label}`;
  if (fileType === "image") {
    return [
      { type: "text", text: title },
      { type: "image", originalContentUrl: url, previewImageUrl: url },
    ];
  }
  const days = PAYSLIP_LINK_TTL_SECONDS / 86400;
  return [{ type: "text", text: `${title}\nดาวน์โหลดสลิป (ลิงก์ใช้ได้ ${days} วัน):\n${url}` }];
}

export interface PayslipStatus {
  id: string;
  fileType: PayslipFileType;
  fileName: string | null;
  sentAt: string | null;
  sendError: string | null;
}

/** Has a file and has not been sent yet. */
export function isSendable(row: { payslip: PayslipStatus | null }): boolean {
  return row.payslip !== null && row.payslip.sentAt === null;
}

/** Unsent and the last send attempt failed or was skipped. */
export function isFailed(row: { payslip: PayslipStatus | null }): boolean {
  return isSendable(row) && row.payslip!.sendError !== null;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/unit/payslip-send.test.ts`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add lib/payslip-send.ts tests/unit/payslip-send.test.ts
git commit -m "feat(payslips): pure helpers for period labels and LINE messages

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 3: Storage accepts images

**Files:**
- Modify: `lib/payslip-storage.ts` (whole file)
- Modify: `tests/integration/payslips.test.ts` (the "rejects a non-PDF file" test)

- [ ] **Step 1: Update the existing test and add an image test**

In `tests/integration/payslips.test.ts`, replace the test `rejects a non-PDF file` with:

```ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/integration/payslips.test.ts`
Expected: FAIL — JPG test fails with "รองรับเฉพาะไฟล์ PDF" and `payslip.fileType` is undefined (type error / undefined).

- [ ] **Step 3: Rewrite `lib/payslip-storage.ts`**

```ts
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import type { PayslipFileType } from "./payslip-send";

/** Same shape as lib/leave-attachments.ts's uploadLeaveAttachment. */
const ALLOWED: Record<string, { fileType: PayslipFileType; extension: string; maxBytes: number }> = {
  "application/pdf": { fileType: "pdf", extension: "pdf", maxBytes: 10 * 1024 * 1024 },
  // LINE's image message preview must be <= 1 MB and we reuse one URL for both.
  "image/jpeg": { fileType: "image", extension: "jpg", maxBytes: 1024 * 1024 },
  "image/png": { fileType: "image", extension: "png", maxBytes: 1024 * 1024 },
};

export interface StoredPayslipFile {
  path: string;
  fileType: PayslipFileType;
  mime: string;
  name: string;
}

export async function uploadPayslipFile(personId: string, payPeriod: string, file: File): Promise<StoredPayslipFile> {
  const rule = ALLOWED[file.type];
  if (!rule) {
    throw new Error("รองรับเฉพาะไฟล์ PDF, JPG หรือ PNG");
  }
  if (file.size <= 0) {
    throw new Error("ไฟล์สลิปเงินเดือนว่างเปล่า");
  }
  if (file.size > rule.maxBytes) {
    throw new Error(
      rule.fileType === "pdf"
        ? "ไฟล์ PDF สลิปเงินเดือนต้องมีขนาดไม่เกิน 10 MB"
        : "รูปสลิปเงินเดือนต้องมีขนาดไม่เกิน 1 MB"
    );
  }

  const path = `${personId}/${payPeriod}-${crypto.randomUUID()}.${rule.extension}`;
  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("payslips")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return { path, fileType: rule.fileType, mime: file.type, name: file.name || `payslip.${rule.extension}` };
}
```

(Do not run the tests yet; Task 5 makes them pass.)

- [ ] **Step 4: Commit**

```bash
git add lib/payslip-storage.ts tests/integration/payslips.test.ts
git commit -m "feat(payslips): accept JPG/PNG payslip files

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 4: `pushMessages` in `lib/line.ts`

**Files:**
- Modify: `lib/line.ts` (append after `notifyPerson`)
- Test: `tests/integration/payslips-bulk.test.ts` (created here, extended in Task 5)

- [ ] **Step 1: Write the failing test file**

```ts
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

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  stubLineEnv();
  fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/integration/payslips-bulk.test.ts`
Expected: FAIL — `pushMessages` is not exported from `@/lib/line`.

- [ ] **Step 3: Implement — append to `lib/line.ts`**

```ts
export type PushResult =
  | { status: "sent" }
  | { status: "skipped"; reason: string }
  | { status: "failed"; reason: string };

/**
 * Like notifyPerson, but for callers that must know the outcome (bulk payslip send): returns a result instead
 * of swallowing it. Never throws.
 */
export async function pushMessages(personId: string, messages: object[]): Promise<PushResult> {
  try {
    const token = getLineConfig()?.messagingAccessToken;
    if (!token) return { status: "skipped", reason: "ยังไม่ได้ตั้งค่า LINE สำหรับส่งข้อความ" };
    const { data, error } = await createServiceRoleSupabaseClient()
      .from("line_links")
      .select("line_user_id, notify_enabled")
      .eq("person_id", personId)
      .maybeSingle();
    if (error) return { status: "failed", reason: "อ่านข้อมูลการเชื่อมต่อ LINE ไม่สำเร็จ" };
    if (!data) return { status: "skipped", reason: "ยังไม่เชื่อม LINE" };
    if (!data.notify_enabled) return { status: "skipped", reason: "พนักงานปิดการแจ้งเตือน LINE" };
    const response = await fetch(LINE_PUSH_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: data.line_user_id, messages }),
    });
    if (!response.ok) return { status: "failed", reason: `LINE ตอบกลับข้อผิดพลาด (${response.status})` };
    return { status: "sent" };
  } catch (error) {
    console.error("LINE push failed", error);
    return { status: "failed", reason: "ส่งข้อความไป LINE ไม่สำเร็จ" };
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/integration/payslips-bulk.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/line.ts tests/integration/payslips-bulk.test.ts
git commit -m "feat(line): pushMessages returns the outcome of a LINE push

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 5: Service layer in `lib/payslips.ts`

**Files:**
- Modify: `lib/payslips.ts`
- Test: `tests/integration/payslips.test.ts`, `tests/integration/payslips-bulk.test.ts`

- [ ] **Step 1: Add failing tests to `tests/integration/payslips.test.ts`**

Append inside the `describe("upload", ...)` block:

```ts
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
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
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

      const lineCalls = fetchMock.mock.calls.filter(([url]) => String(url).includes("api.line.me"));
      expect(lineCalls).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
```

Change the first import line of that file to `import { describe, expect, it, vi } from "vitest";`.

Also in `describe("listForEmployee", ...)` add:

```ts
  it("includes the file type so the app can show images", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedPerson();
    await upload(ownerClient, personId, "2026-09-01", makePdf());

    const [payslip] = await listForEmployee(personId);

    expect(payslip.fileType).toBe("pdf");
  });
```

- [ ] **Step 2: Add failing tests to `tests/integration/payslips-bulk.test.ts`**

Replace the import block at the top with:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushMessages } from "@/lib/line";
import { deleteFor, listForPeriod, sendOne, upload } from "@/lib/payslips";
import { signInWithUsername, usernameToSyntheticEmail } from "@/lib/auth";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
```

Add these helpers after `linkLine`:

```ts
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
```

Append these describes at the end of the file:

```ts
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
  it("sends a PDF as a link message and records sent_at", async () => {
    const ownerClient = await seedOwnerClient();
    const personId = await seedEmployee("active", "S1");
    await linkLine(personId);
    await upload(ownerClient, personId, "2026-09-01", pdf());

    const result = await sendOne(ownerClient, personId, "2026-09-01");

    expect(result).toEqual({ status: "sent" });
    const body = JSON.parse((fetchMock.mock.calls.at(-1)![1] as RequestInit).body as string);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].text).toContain("กันยายน 2569");
    expect(body.messages[0].text).toMatch(/https?:\/\//);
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
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx vitest run tests/integration/payslips.test.ts tests/integration/payslips-bulk.test.ts`
Expected: FAIL — `listForPeriod`, `sendOne`, `deleteFor` not exported; `fileType` undefined.

- [ ] **Step 4: Rewrite `lib/payslips.ts`**

Replace the whole file with:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission, type Action } from "./permissions";
import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { uploadPayslipFile } from "./payslip-storage";
import { pushMessages, type PushResult } from "./line";
import {
  PAYSLIP_LINK_TTL_SECONDS,
  buildPayslipMessages,
  normalizePayPeriod,
  payPeriodLabel,
  type PayslipFileType,
  type PayslipStatus,
} from "./payslip-send";

export { PermissionDeniedError } from "./permissions";

/**
 * Payslips (CONTEXT.md-to-be: Payslip; emp-app spec ticket 06). Read-only
 * for Employees — no payroll calculation happens in this system, only
 * file storage/retrieval. Employee-side functions use the service-role
 * client, keyed by a `person_id` that came from a verified Employee App
 * Access Token, same posture as lib/attendance.ts/lib/leave.ts. Admin-side
 * functions reuse the existing `employees` permission resource rather than
 * introducing a new one (read to view, update to upload/delete/send).
 *
 * Uploading does NOT notify the employee: the admin attaches files for a
 * whole month first, then sends them in one go (`sendOne` per employee,
 * see app/admin/payslips).
 */

function requireCan(supabase: SupabaseClient, action: Action) {
  return requirePermission(supabase, "employees", action);
}

export interface Payslip {
  id: string;
  payPeriod: string;
  createdAt: string;
  fileType: PayslipFileType;
}

const PAYSLIP_COLUMNS = "id, pay_period, created_at, file_type";

function toPayslip(row: { id: string; pay_period: string; created_at: string; file_type: string }): Payslip {
  return {
    id: row.id,
    payPeriod: row.pay_period,
    createdAt: row.created_at,
    fileType: row.file_type as PayslipFileType,
  };
}

/** Every Payslip belonging to the given Employee, most recent pay period first. */
export async function listForEmployee(personId: string): Promise<Payslip[]> {
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .select(PAYSLIP_COLUMNS)
    .eq("person_id", personId)
    .order("pay_period", { ascending: false });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map(toPayslip);
}

/**
 * A signed, time-limited download URL — only ever for a Payslip belonging
 * to `personId` (never trusted from the request; always the verified
 * token's subject). Returns `null` if the Payslip doesn't exist or belongs
 * to someone else, so callers can 404 without leaking which case it was.
 */
export async function getDownloadUrl(personId: string, payslipId: string): Promise<string | null> {
  const admin = createServiceRoleSupabaseClient();
  const { data: payslip, error } = await admin
    .from("payslips")
    .select("file_path")
    .eq("id", payslipId)
    .eq("person_id", personId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!payslip) {
    return null;
  }

  const { data, error: signError } = await admin.storage
    .from("payslips")
    .createSignedUrl(payslip.file_path, 60 * 60);

  if (signError || !data) {
    throw new Error(signError?.message ?? "ไม่สามารถสร้างลิงก์ดาวน์โหลดได้");
  }

  return data.signedUrl;
}

/**
 * Admin uploads (or re-uploads, replacing the file) a Payslip file (PDF or
 * JPG/PNG) for a given Employee and pay period. Replacing clears the sent
 * status so the new file gets sent. Requires `employees:update`.
 */
export async function upload(
  supabase: SupabaseClient,
  personId: string,
  payPeriod: string,
  file: File
): Promise<Payslip> {
  await requireCan(supabase, "update");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  }

  const admin = createServiceRoleSupabaseClient();

  // Looked up before uploading the new file (not after), to keep the
  // window in which a concurrent re-upload could read the same "existing"
  // value as small as possible. A true simultaneous double-upload can
  // still orphan one file in Storage (a leftover unreferenced blob, not a
  // data-integrity problem — the row always ends up pointing at a valid
  // file) rather than a repo-documented risk worth a transactional RPC for.
  const { data: existing } = await admin
    .from("payslips")
    .select("file_path")
    .eq("person_id", personId)
    .eq("pay_period", payPeriod)
    .maybeSingle();

  const stored = await uploadPayslipFile(personId, payPeriod, file);

  const { data, error } = await admin
    .from("payslips")
    .upsert(
      {
        person_id: personId,
        pay_period: payPeriod,
        file_path: stored.path,
        file_type: stored.fileType,
        file_mime: stored.mime,
        file_name: stored.name,
        sent_at: null,
        send_error: null,
        uploaded_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "person_id,pay_period" }
    )
    .select(PAYSLIP_COLUMNS)
    .single();

  if (error || !data) {
    await admin.storage.from("payslips").remove([stored.path]);
    throw new Error(error?.message ?? "ไม่สามารถอัปโหลดสลิปเงินเดือนได้");
  }

  if (existing && existing.file_path !== stored.path) {
    await admin.storage.from("payslips").remove([existing.file_path]);
  }

  return toPayslip(data);
}

// ---------------------------------------------------------------- bulk send

export interface PeriodRow {
  personId: string;
  employeeCode: string;
  name: string;
  departmentName: string | null;
  /** Linked to LINE and has notifications on, i.e. a push can reach them. */
  lineLinked: boolean;
  lineNotifyEnabled: boolean;
  payslip: PayslipStatus | null;
}

/** Employees that still work here: probation and active (not suspended or terminated). */
const ACTIVE_STATUSES = ["probation", "active"];

interface EmploymentListRow {
  person_id: string;
  employee_code: string;
  departments: { name: string } | null;
  people: { prefix: string | null; first_name: string; last_name: string } | null;
}

/** Every active employee with their payslip (if any) for the month and their LINE status. Requires `employees:read`. */
export async function listForPeriod(supabase: SupabaseClient, payPeriod: string): Promise<PeriodRow[]> {
  await requireCan(supabase, "read");
  const period = normalizePayPeriod(payPeriod);

  const { data: employments, error } = await supabase
    .from("employments")
    .select("person_id, employee_code, departments ( name ), people ( prefix, first_name, last_name )")
    .in("status", ACTIVE_STATUSES)
    .order("employee_code", { ascending: true });
  if (error) throw new Error(error.message);

  const admin = createServiceRoleSupabaseClient();
  const [{ data: payslips, error: payslipError }, { data: links, error: linkError }] = await Promise.all([
    admin.from("payslips").select("id, person_id, file_type, file_name, sent_at, send_error").eq("pay_period", period),
    admin.from("line_links").select("person_id, notify_enabled"),
  ]);
  if (payslipError) throw new Error(payslipError.message);
  if (linkError) throw new Error(linkError.message);

  const payslipByPerson = new Map((payslips ?? []).map((row) => [row.person_id as string, row]));
  const linkByPerson = new Map((links ?? []).map((row) => [row.person_id as string, row]));

  const seen = new Set<string>();
  const rows: PeriodRow[] = [];
  for (const employment of (employments ?? []) as unknown as EmploymentListRow[]) {
    // A person can hold more than one employment; list them once.
    if (seen.has(employment.person_id)) continue;
    seen.add(employment.person_id);
    const person = employment.people;
    const payslip = payslipByPerson.get(employment.person_id);
    const link = linkByPerson.get(employment.person_id);
    rows.push({
      personId: employment.person_id,
      employeeCode: employment.employee_code,
      name: [person?.prefix, person?.first_name, person?.last_name].filter(Boolean).join(" "),
      departmentName: employment.departments?.name ?? null,
      lineLinked: link !== undefined,
      lineNotifyEnabled: link?.notify_enabled ?? true,
      payslip: payslip
        ? {
            id: payslip.id,
            fileType: payslip.file_type as PayslipFileType,
            fileName: payslip.file_name,
            sentAt: payslip.sent_at,
            sendError: payslip.send_error,
          }
        : null,
    });
  }
  return rows;
}

/** Removes an employee's payslip for the month (row and stored file). Requires `employees:update`. */
export async function deleteFor(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<void> {
  await requireCan(supabase, "update");
  const period = normalizePayPeriod(payPeriod);
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .delete()
    .eq("person_id", personId)
    .eq("pay_period", period)
    .select("file_path")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) await admin.storage.from("payslips").remove([data.file_path]);
}

/** A short-lived URL for an admin to open the attached file. Requires `employees:read`. */
export async function getPreviewUrl(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<string | null> {
  await requireCan(supabase, "read");
  const admin = createServiceRoleSupabaseClient();
  const { data, error } = await admin
    .from("payslips")
    .select("file_path")
    .eq("person_id", personId)
    .eq("pay_period", normalizePayPeriod(payPeriod))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { data: signed, error: signError } = await admin.storage.from("payslips").createSignedUrl(data.file_path, 60 * 60);
  if (signError || !signed) throw new Error(signError?.message ?? "ไม่สามารถสร้างลิงก์ดูไฟล์ได้");
  return signed.signedUrl;
}

/**
 * Sends one employee's payslip for the month over LINE and records the outcome on the row
 * (`sent_at` on success, `send_error` otherwise). Never throws for LINE problems — the bulk loop
 * must keep going. Requires `employees:update`.
 */
export async function sendOne(supabase: SupabaseClient, personId: string, payPeriod: string): Promise<PushResult> {
  await requireCan(supabase, "update");
  const period = normalizePayPeriod(payPeriod);
  const admin = createServiceRoleSupabaseClient();

  const { data: payslip, error } = await admin
    .from("payslips")
    .select("id, file_path, file_type")
    .eq("person_id", personId)
    .eq("pay_period", period)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!payslip) return { status: "failed", reason: "ยังไม่ได้แนบไฟล์สลิปเงินเดือน" };

  const { data: signed, error: signError } = await admin.storage
    .from("payslips")
    .createSignedUrl(payslip.file_path, PAYSLIP_LINK_TTL_SECONDS);
  const result: PushResult =
    signError || !signed
      ? { status: "failed", reason: "สร้างลิงก์ไฟล์สลิปไม่สำเร็จ" }
      : await pushMessages(personId, buildPayslipMessages(payslip.file_type as PayslipFileType, payPeriodLabel(period), signed.signedUrl));

  const { error: updateError } = await admin
    .from("payslips")
    .update(
      result.status === "sent"
        ? { sent_at: new Date().toISOString(), send_error: null }
        : { sent_at: null, send_error: result.reason }
    )
    .eq("id", payslip.id);
  if (updateError) throw new Error(updateError.message);

  return result;
}
```

- [ ] **Step 5: Run to verify tests pass**

Run: `npx vitest run tests/integration/payslips.test.ts tests/integration/payslips-bulk.test.ts tests/integration/payslips-routes.test.ts`
Expected: PASS. If `payslips-routes.test.ts` asserts the exact payslip shape with `toEqual`, add `fileType: "pdf"` to its expectation (additive API change, intended).

- [ ] **Step 6: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors. (The edit dialog / `uploadPayslipAction` still compile: `upload` keeps its signature.)

- [ ] **Step 7: Commit**

```bash
git add lib/payslips.ts tests/integration
git commit -m "feat(payslips): list by month, delete, preview and send over LINE

Upload no longer pushes a LINE notification; sending is now explicit.

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 6: Server actions

**Files:**
- Create: `app/admin/payslips/actions.ts`

- [ ] **Step 1: Write the actions**

```ts
"use server";

import { revalidatePath } from "next/cache";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { deleteFor, getPreviewUrl, sendOne, upload } from "@/lib/payslips";
import { normalizePayPeriod } from "@/lib/payslip-send";
import type { PushResult } from "@/lib/line";

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function uploadPayslipFileAction(formData: FormData): Promise<{ error?: string }> {
  const personId = formData.get("personId")?.toString() ?? "";
  const file = formData.get("file");
  if (!personId) return { error: "ไม่พบพนักงาน" };
  if (!(file instanceof File) || file.size === 0) return { error: "กรุณาเลือกไฟล์" };
  try {
    const period = normalizePayPeriod(formData.get("month")?.toString() ?? "");
    await upload(await createServerActionSupabaseClient(), personId, period, file);
    revalidatePath("/admin/payslips");
    return {};
  } catch (error) {
    return { error: message(error, "ไม่สามารถอัปโหลดสลิปเงินเดือนได้") };
  }
}

export async function deletePayslipAction(personId: string, month: string): Promise<{ error?: string }> {
  try {
    await deleteFor(await createServerActionSupabaseClient(), personId, month);
    revalidatePath("/admin/payslips");
    return {};
  } catch (error) {
    return { error: message(error, "ไม่สามารถลบสลิปเงินเดือนได้") };
  }
}

export async function previewPayslipAction(personId: string, month: string): Promise<{ url?: string; error?: string }> {
  try {
    const url = await getPreviewUrl(await createServerActionSupabaseClient(), personId, month);
    return url ? { url } : { error: "ไม่พบไฟล์สลิปเงินเดือน" };
  } catch (error) {
    return { error: message(error, "ไม่สามารถเปิดไฟล์ได้") };
  }
}

/** One iteration of the bulk-send loop; the client calls this once per employee. */
export async function sendPayslipAction(personId: string, month: string): Promise<PushResult> {
  try {
    return await sendOne(await createServerActionSupabaseClient(), personId, month);
  } catch (error) {
    return { status: "failed", reason: message(error, "ส่งสลิปเงินเดือนไม่สำเร็จ") };
  }
}
```

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add app/admin/payslips/actions.ts
git commit -m "feat(payslips): server actions for the bulk send page

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 7: Page, client component, sidebar link

**Files:**
- Create: `app/admin/payslips/page.tsx`
- Create: `app/admin/payslips/payslip-manager.tsx`
- Modify: `app/admin/layout.tsx` (the `if (canViewEmployees)` block around line 93)

- [ ] **Step 1: Write `page.tsx`**

```tsx
import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/auth";
import { canPerform, getOwnGrants } from "@/lib/permissions";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { PermissionDeniedError, listForPeriod } from "@/lib/payslips";
import { normalizePayPeriod } from "@/lib/payslip-send";
import { PayslipManager } from "./payslip-manager";

export const metadata = { title: "สลิปเงินเดือน" };

function currentMonth(): string {
  // Bangkok calendar month, as "YYYY-MM".
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit" }).format(new Date());
}

export default async function PayslipsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month: rawMonth } = await searchParams;
  let month = currentMonth();
  try {
    if (rawMonth) month = normalizePayPeriod(rawMonth).slice(0, 7);
  } catch {
    // An invalid ?month= falls back to the current month.
  }

  const supabase = await createServerActionSupabaseClient();
  const profile = await getCurrentProfile(supabase);
  if (!profile) redirect("/login");
  const grants = profile.role === "owner" ? [] : await getOwnGrants(supabase);
  const canEdit = canPerform(profile, "employees", "update", grants);

  let rows;
  try {
    rows = await listForPeriod(supabase, month);
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      return (
        <div className="admin-page">
          <h1 className="text-3xl font-semibold">สลิปเงินเดือน</h1>
          <p>บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลพนักงาน กรุณาขอสิทธิ์ employees:read</p>
        </div>
      );
    }
    throw error;
  }

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">เงินเดือน</p>
          <h1 className="text-3xl font-semibold tracking-tight">สลิปเงินเดือน</h1>
          <p className="text-sm text-muted-foreground">
            เลือกเดือน แนบไฟล์ PDF หรือรูปภาพให้พนักงานแต่ละคน แล้วกดส่งสลิปทาง LINE
          </p>
        </div>
      </div>
      <PayslipManager month={month} rows={rows} canEdit={canEdit} />
    </div>
  );
}
```

- [ ] **Step 2: Write `payslip-manager.tsx`**

```tsx
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { PeriodRow } from "@/lib/payslips";
import { isFailed, isSendable, payPeriodLabel } from "@/lib/payslip-send";
import { deletePayslipAction, previewPayslipAction, sendPayslipAction, uploadPayslipFileAction } from "./actions";

type RowResult = { status: "sent" | "skipped" | "failed"; reason?: string };

const dateTime = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

function StatusCell({ row, sending, result }: { row: PeriodRow; sending: boolean; result?: RowResult }) {
  if (sending) return <Badge variant="outline">กำลังส่ง...</Badge>;
  if (result && result.status !== "sent") return <Badge variant="destructive" title={result.reason}>⚠ {result.reason}</Badge>;
  const payslip = row.payslip;
  if (!payslip) return <span className="text-muted-foreground">○ ยังไม่แนบ</span>;
  if (payslip.sentAt) return <Badge variant="secondary">✉ ส่งแล้ว {dateTime.format(new Date(payslip.sentAt))}</Badge>;
  if (payslip.sendError) return <Badge variant="destructive" title={payslip.sendError}>⚠ {payslip.sendError}</Badge>;
  return <Badge>✓ แนบแล้ว</Badge>;
}

export function PayslipManager({ month, rows, canEdit }: { month: string; rows: PeriodRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [running, setRunning] = useState(false);
  const [confirm, setConfirm] = useState<"all" | "failed" | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const refresh = () => startTransition(() => router.refresh());
  const sendable = rows.filter(isSendable);
  const failed = rows.filter(isFailed);
  const label = payPeriodLabel(month);

  async function attach(personId: string, file: File | undefined) {
    if (!file) return;
    setBusyId(personId);
    const form = new FormData();
    form.set("personId", personId);
    form.set("month", month);
    form.set("file", file);
    const { error } = await uploadPayslipFileAction(form);
    setBusyId(null);
    if (error) toast.error(error);
    else {
      setResults(({ [personId]: _dropped, ...rest }) => rest);
      refresh();
    }
  }

  async function remove(personId: string) {
    setBusyId(personId);
    const { error } = await deletePayslipAction(personId, month);
    setBusyId(null);
    if (error) toast.error(error);
    else refresh();
  }

  async function preview(personId: string) {
    // Open the tab synchronously so the popup blocker allows it, then point it at the signed URL.
    const tab = window.open("", "_blank");
    const { url, error } = await previewPayslipAction(personId, month);
    if (url && tab) tab.location.href = url;
    else {
      tab?.close();
      toast.error(error ?? "ไม่สามารถเปิดไฟล์ได้");
    }
  }

  async function runSend(targets: PeriodRow[]) {
    setRunning(true);
    let sent = 0;
    let problems = 0;
    for (const row of targets) {
      setSendingId(row.personId);
      const result = await sendPayslipAction(row.personId, month);
      setResults((previous) => ({ ...previous, [row.personId]: result }));
      if (result.status === "sent") sent += 1;
      else problems += 1;
    }
    setSendingId(null);
    setRunning(false);
    refresh();
    if (problems === 0) toast.success(`ส่งสลิปเงินเดือนแล้ว ${sent} คน`);
    else toast.warning(`ส่งสำเร็จ ${sent} คน, ไม่สำเร็จ/ข้าม ${problems} คน — ดูเหตุผลในตาราง`);
  }

  const confirmTargets = confirm === "failed" ? failed : sendable;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="payslip-month" className="text-sm font-medium">เดือน</label>
          <Input
            id="payslip-month"
            type="month"
            value={month}
            disabled={running}
            onChange={(event) => event.target.value && router.push(`/admin/payslips?month=${event.target.value}`)}
            className="w-48"
          />
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {failed.length > 0 && (
              <Button variant="outline" disabled={running} onClick={() => setConfirm("failed")}>
                ส่งซ้ำเฉพาะที่ล้มเหลว ({failed.length})
              </Button>
            )}
            <Button disabled={running || sendable.length === 0} onClick={() => setConfirm("all")}>
              {running ? "กำลังส่ง..." : `ส่งสลิปเงินเดือน (${sendable.length} คน)`}
            </Button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">ไม่มีพนักงานที่ทำงานอยู่</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>รหัส</TableHead>
              <TableHead>ชื่อ</TableHead>
              <TableHead>แผนก</TableHead>
              <TableHead>LINE</TableHead>
              <TableHead>สถานะสลิป</TableHead>
              <TableHead className="text-right">ไฟล์</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.personId}>
                <TableCell>{row.employeeCode}</TableCell>
                <TableCell>{row.name}</TableCell>
                <TableCell>{row.departmentName ?? "-"}</TableCell>
                <TableCell>{row.lineLinked ? (row.lineNotifyEnabled ? "เชื่อมแล้ว" : "ปิดแจ้งเตือน") : <span className="text-muted-foreground">ยังไม่เชื่อม</span>}</TableCell>
                <TableCell>
                  <StatusCell row={row} sending={sendingId === row.personId} result={results[row.personId]} />
                  {row.payslip?.fileName && <div className="mt-1 text-xs text-muted-foreground">{row.payslip.fileName}</div>}
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    {row.payslip && (
                      <Button size="sm" variant="ghost" onClick={() => preview(row.personId)}>ดู</Button>
                    )}
                    {canEdit && (
                      <>
                        <input
                          ref={(element) => { fileInputs.current[row.personId] = element; }}
                          type="file"
                          accept="application/pdf,image/jpeg,image/png"
                          className="hidden"
                          onChange={(event) => {
                            void attach(row.personId, event.target.files?.[0]);
                            event.target.value = "";
                          }}
                        />
                        <Button size="sm" variant="outline" disabled={running || busyId === row.personId} onClick={() => fileInputs.current[row.personId]?.click()}>
                          {busyId === row.personId ? "กำลังอัปโหลด..." : row.payslip ? "แทนที่ไฟล์" : "เพิ่มไฟล์"}
                        </Button>
                        {row.payslip && (
                          <Button size="sm" variant="ghost" disabled={running || busyId === row.personId} onClick={() => remove(row.personId)}>ลบ</Button>
                        )}
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ส่งสลิปเงินเดือนงวด {label}</AlertDialogTitle>
            <AlertDialogDescription>
              จะส่งสลิปให้พนักงาน {confirmTargets.length} คนทาง LINE ทีละคน พนักงานที่ยังไม่เชื่อม LINE จะถูกข้ามและแสดงเหตุผลในตาราง
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const targets = confirmTargets; setConfirm(null); void runSend(targets); }}>
              ยืนยันส่ง
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
```

If any imported UI component name or export differs (check `components/ui/alert-dialog.tsx`, `table.tsx`, `badge.tsx` exports and the `Badge` `variant` names), adjust the import to the actual export; do not change behavior.

- [ ] **Step 3: Add the sidebar link**

In `app/admin/layout.tsx`, in the `if (canViewEmployees)` block, add one entry after the attendance link:

```tsx
      { type: "link", href: "/admin/attendance", label: "เวลาเข้า-ออกงาน", description: "บันทึกลงเวลาจากแอป" },
      { type: "link", href: "/admin/payslips", label: "สลิปเงินเดือน", description: "อัปโหลดและส่งทาง LINE" },
```

- [ ] **Step 4: Type-check and lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: no errors. Fix any lint rule complaints (e.g. the unused `_dropped` variable: if flagged, replace that state update with `setResults((previous) => { const next = { ...previous }; delete next[personId]; return next; })`).

- [ ] **Step 5: Manual check in the browser (dev server)**

Run: `npm run dev`, sign in as an Owner, open `/admin/payslips`. Verify:
1. Sidebar shows "สลิปเงินเดือน"; month defaults to the current month; changing it reloads rows.
2. Attaching a PDF and a PNG marks each row "✓ แนบแล้ว"; "ดู" opens the file; "แทนที่ไฟล์" replaces it; "ลบ" removes it.
3. The send button shows the right count, confirms, then walks rows one by one. A row without LINE ends with "⚠ ยังไม่เชื่อม LINE" and the others are unaffected; "ส่งซ้ำเฉพาะที่ล้มเหลว" appears.
4. With LINE configured (`LINE_MESSAGING_ACCESS_TOKEN` etc. in `.env.local`) and a linked employee, confirm a real push arrives: PDF as a link text, PNG as an image. (Local Supabase serves `http://` URLs, which LINE rejects for images; for the image check use a hosted Supabase env or accept the failure message locally.)
5. A 10 MB PDF uploads without a body-size error.

- [ ] **Step 6: Commit**

```bash
git add app/admin/payslips app/admin/layout.tsx
git commit -m "feat(payslips): admin page to upload and bulk-send payslips over LINE

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 8: Update the old employee-dialog upload form

**Files:**
- Modify: `app/admin/employees/edit-employee-dialog.tsx` (lines ~409-414)
- Modify: `app/admin/employees/actions.ts` (`uploadPayslipAction`, ~line 169-192)

- [ ] **Step 1: Accept images and say so in the dialog**

In `edit-employee-dialog.tsx` change:
- `รองรับ PDF และแทนที่ไฟล์เดิมเมื่อเลือกเดือนซ้ำ` → `รองรับ PDF และรูปภาพ JPG/PNG แทนที่ไฟล์เดิมเมื่อเลือกเดือนซ้ำ — การส่งทาง LINE ทำที่เมนู "สลิปเงินเดือน"`
- `<Label ...>ไฟล์ PDF</Label>` → `ไฟล์ PDF หรือรูปภาพ`
- `accept="application/pdf"` → `accept="application/pdf,image/jpeg,image/png"`

In `actions.ts` change the empty-file message `"กรุณาเลือกไฟล์ PDF"` → `"กรุณาเลือกไฟล์ PDF หรือรูปภาพ"`.

- [ ] **Step 2: Type-check, lint and run the full test suite**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: all pass. Any pre-existing failures unrelated to payslips: note them, do not fix.

- [ ] **Step 3: Commit**

```bash
git add app/admin/employees
git commit -m "feat(employees): payslip upload in employee dialog accepts images

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

### Task 9: Update the spec to match decisions

**Files:**
- Modify: `docs/superpowers/specs/2026-10-01-payslip-bulk-send-design.md`

- [ ] **Step 1:** In the spec, change "max 10 MB" in the UI section to "PDF max 10 MB, image max 1 MB (LINE preview limit)"; add that "active" means employment status `probation` or `active`; add that signed links live 7 days (images stop loading in chat after that); replace "month/year picker (date-picker)" with the native month input.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/specs/2026-10-01-payslip-bulk-send-design.md
git commit -m "docs: align payslip spec with implementation decisions

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RRMuovucCcQXqvdYvi7ZhB"
```

---

## Self-Review

**Spec coverage:** menu + route (T7), month picker (T7), active employee list (T5 `listForPeriod`, T7), PDF/image attach with replace (T3, T5, T7), attached/sent/failed markers (T2 helpers, T7 `StatusCell`), send button with count + confirm (T7), per-employee loop + skip unlinked + retry failed (T4, T5 `sendOne`, T7 `runSend`), PDF as link / image as image message (T2 `buildPayslipMessages`), upload no longer auto-notifies (T5, tested), reset on replace (T5, tested), migration columns + bucket MIME (T1), employee-app `fileType` (T5), permissions via `employees` (T5 `requireCan`, T7 `canEdit`), body size limit (T1). Spec deviations are listed at the top and applied to the spec in T9.

**Placeholder scan:** none; every code step contains the code. The only conditional instruction (T7 Step 2 import names, T5 route-test shape) tells the engineer exactly what to check.

**Type consistency:** `PayslipStatus` (T2) is the `payslip` field of `PeriodRow` (T5) and consumed by `isSendable`/`isFailed` (T2) and the UI (T7). `PushResult` (T4) is returned by `sendOne` (T5) and `sendPayslipAction` (T6) and typed as `RowResult` in T7 (`status`/`reason` compatible). `normalizePayPeriod`/`payPeriodLabel` signatures are the same in T2, T5, T6, T7. `uploadPayslipFile` returns `StoredPayslipFile` (T3) consumed in `upload` (T5).
