import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { confirmTelegramLink, hashLinkCode, safeNextPath, type TelegramLinkStore } from "@/lib/telegram-link";

const code = "abcdefghijklmnopqrstuvwxyz012345";
const owner = { id: "profile-1", role: "owner" as const, is_active: true };

function fakeStore(found: { telegramUserId: string; label: string } | null) {
  return {
    findCode: vi.fn(async () => found),
    consumeCode: vi.fn(async () => found),
    saveLink: vi.fn(async () => undefined),
    findLink: vi.fn(async () => null),
    removeLink: vi.fn(async () => undefined),
  } satisfies TelegramLinkStore;
}

describe("safeNextPath", () => {
  it("allows only the Telegram link page with a well-formed code", () => {
    expect(safeNextPath(`/telegram-link?code=${code}`)).toBe(`/telegram-link?code=${code}`);
    for (const bad of [null, "", "/admin", "//evil.example", "https://evil.example/telegram-link?code=" + code,
      `/telegram-link?code=${code}&next=//evil`, "/telegram-link?code=short"]) {
      expect(safeNextPath(bad)).toBeNull();
    }
  });
});

describe("confirmTelegramLink", () => {
  it("consumes the code by its hash and links the signed-in profile", async () => {
    const store = fakeStore({ telegramUserId: "42", label: "@boss" });
    expect(await confirmTelegramLink(store, owner, code)).toBe(true);
    expect(hashLinkCode(code)).toBe(createHash("sha256").update(code).digest("hex"));
    expect(store.consumeCode).toHaveBeenCalledWith(hashLinkCode(code));
    expect(store.saveLink).toHaveBeenCalledWith("42", "profile-1");
  });

  it("links nothing when the code is unknown, used or expired", async () => {
    const store = fakeStore(null);
    expect(await confirmTelegramLink(store, owner, code)).toBe(false);
    expect(store.saveLink).not.toHaveBeenCalled();
  });

  it("refuses a deactivated account without spending the code", async () => {
    const store = fakeStore({ telegramUserId: "42", label: "@boss" });
    expect(await confirmTelegramLink(store, { ...owner, is_active: false }, code)).toBe(false);
    expect(store.consumeCode).not.toHaveBeenCalled();
  });
});
