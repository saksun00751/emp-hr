import { describe, expect, it, vi } from "vitest";
import { resolveShortMapsLink } from "@/lib/google-short-link";

const LINK = "https://maps.app.goo.gl/AbC123";

function redirects(...locations: string[]) {
  const fetcher = vi.fn<typeof fetch>();
  for (const location of locations) {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location } }));
  }
  return fetcher;
}

describe("resolveShortMapsLink", () => {
  it("อ่านพิกัดจากปลายทาง redirect โดยไม่โหลดหน้าปลายทาง", async () => {
    const fetcher = redirects("https://www.google.com/maps/place/X/@1,2,17z/data=!3d13.7563!4d100.5018");
    await expect(resolveShortMapsLink(LINK, fetcher)).resolves.toEqual({ latitude: 13.7563, longitude: 100.5018 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it.each([
    "https://evilgoogle.com/maps/@13,100,15z",
    "https://google.com.evil.com/maps/@13,100,15z",
    "http://www.google.com/maps/@13,100,15z",
    "https://127.0.0.1/maps/@13,100,15z",
  ])("ปฏิเสธปลายทาง %s", async (location) => {
    await expect(resolveShortMapsLink(LINK, redirects(location))).resolves.toBeNull();
  });

  it("ตามไม่เกิน 5 ครั้ง", async () => {
    const fetcher = redirects(...Array<string>(8).fill("https://www.google.com/loop"));
    await expect(resolveShortMapsLink(LINK, fetcher)).resolves.toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it("คืน null เมื่อไม่ redirect หรือ fetch ล้มเหลว", async () => {
    const ok = vi.fn<typeof fetch>().mockResolvedValue(new Response("x", { status: 200 }));
    const fail = vi.fn<typeof fetch>().mockRejectedValue(new Error("timeout"));
    await expect(resolveShortMapsLink(LINK, ok)).resolves.toBeNull();
    await expect(resolveShortMapsLink(LINK, fail)).resolves.toBeNull();
  });

  it("ไม่เรียกเครือข่ายถ้าไม่ใช่ลิงก์สั้น", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(resolveShortMapsLink("https://example.com/x", fetcher)).resolves.toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
