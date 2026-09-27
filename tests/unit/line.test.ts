import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildAuthorizeUrl, callbackUrl, LineError, signState, verifyState } from "@/lib/line";
import { appDeepLink, returnToAppPage } from "@/lib/line-route";
import type { LineConfig } from "@/lib/supabase/env";

/** Pure logic of the LINE integration: OAuth state signing, the authorize URL and the hand-back page. No I/O. */

const KEY = crypto.randomBytes(32);
const OTHER_KEY = crypto.randomBytes(32);
const PERSON_ID = "11111111-1111-4111-8111-111111111111";
const CONFIG: LineConfig = {
  loginChannelId: "1234567890",
  loginChannelSecret: "secret",
  messagingAccessToken: null,
  publicBaseUrl: "https://hr.example.com",
};

describe("LINE OAuth state", () => {
  it("round-trips a link state bound to the employee", () => {
    const token = signState({ purpose: "link", personId: PERSON_ID }, Date.now(), KEY);
    expect(verifyState(token, Date.now(), KEY)).toEqual({ purpose: "link", personId: PERSON_ID });
  });

  it("round-trips a login state", () => {
    expect(verifyState(signState({ purpose: "login" }, Date.now(), KEY), Date.now(), KEY)).toEqual({ purpose: "login" });
  });

  it("rejects a state signed with another key", () => {
    const token = signState({ purpose: "link", personId: PERSON_ID }, Date.now(), OTHER_KEY);
    expect(() => verifyState(token, Date.now(), KEY)).toThrow(LineError);
  });

  it("rejects a tampered payload (cannot re-target another employee)", () => {
    const [, sig] = signState({ purpose: "link", personId: PERSON_ID }, Date.now(), KEY).split(".");
    const forged = Buffer.from(
      JSON.stringify({ purpose: "link", personId: "22222222-2222-4222-8222-222222222222", exp: Math.floor(Date.now() / 1000) + 600 }),
    ).toString("base64url");
    expect(() => verifyState(`${forged}.${sig}`, Date.now(), KEY)).toThrow(LineError);
  });

  it("expires after ten minutes", () => {
    const now = Date.now();
    const token = signState({ purpose: "login" }, now, KEY);
    expect(() => verifyState(token, now + 11 * 60 * 1000, KEY)).toThrow(LineError);
    expect(() => verifyState(token, now + 5 * 60 * 1000, KEY)).not.toThrow();
  });

  it("rejects missing or malformed input", () => {
    for (const bad of [null, undefined, "", "abc", "a.b", "."]) {
      expect(() => verifyState(bad, Date.now(), KEY)).toThrow(LineError);
    }
  });
});

describe("authorize URL", () => {
  it("carries the channel, callback, state and asks to add the Official Account", () => {
    const url = new URL(buildAuthorizeUrl(CONFIG, "the-state"));
    expect(url.origin + url.pathname).toBe("https://access.line.me/oauth2/v2.1/authorize");
    expect(url.searchParams.get("client_id")).toBe("1234567890");
    expect(url.searchParams.get("redirect_uri")).toBe(callbackUrl(CONFIG));
    expect(url.searchParams.get("state")).toBe("the-state");
    expect(url.searchParams.get("scope")).toBe("profile openid");
    expect(url.searchParams.get("bot_prompt")).toBe("aggressive");
  });

  it("builds the callback from the public base URL", () => expect(callbackUrl(CONFIG)).toBe("https://hr.example.com/api/line/callback"));
});

describe("hand-back to the app", () => {
  it("builds vconnect://line deep links", () => {
    expect(appDeepLink("linked", { status: "ok" })).toBe("vconnect://line/linked?status=ok");
    expect(appDeepLink("login", { error: "not_linked" })).toBe("vconnect://line/login?error=not_linked");
  });

  it("escapes the message in the page and puts the link in a script safely", async () => {
    const res = returnToAppPage(appDeepLink("linked", { status: "error", message: "<b>x</b>" }), "t", "<script>alert(1)</script>", false);
    const html = await res.text();
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
