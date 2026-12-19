import { describe, expect, it } from "vitest";
import { isShortMapsLink, parseLocationText } from "@/lib/google-maps-url";

const BANGKOK = { latitude: 13.7563, longitude: 100.5018 };

describe("parseLocationText", () => {
  it.each([
    ["@lat,lng", "https://www.google.com/maps/@13.7563,100.5018,15z"],
    ["?q=", "https://www.google.com/maps?q=13.7563,100.5018"],
    ["query= แบบ encode", "https://www.google.com/maps/search/?api=1&query=13.7563%2C100.5018"],
    ["ll=", "https://maps.google.com/?ll=13.7563,100.5018&z=15"],
    ["search path", "https://www.google.com/maps/search/13.7563,+100.5018?entry=tts"],
    ["พิกัดล้วน", " 13.7563, 100.5018 "],
    ["พิกัดในวงเล็บ", "(13.7563,100.5018)"],
  ])("อ่าน %s", (_label, text) => {
    expect(parseLocationText(text)).toEqual(BANGKOK);
  });

  it("ใช้พิกัดหมุด !3d!4d ก่อนพิกัดกลางจอ", () => {
    const url = "https://www.google.com/maps/place/X/@13.7000,100.4000,17z/data=!3m1!4b1!3d13.7563!4d100.5018";
    expect(parseLocationText(url)).toEqual(BANGKOK);
  });

  it.each([
    "https://www.google.com/maps/place/19%C2%B055'53.7%22N+99%C2%B051'50.0%22E/@19.9311605,99.8637163,17z",
    `19°55'53.7"N 99°51'50.0"E`,
  ])("อ่านพิกัดแบบองศา ก่อนพิกัดกลางจอ: %s", (text) => {
    expect(parseLocationText(text)).toEqual({ latitude: 19.931583, longitude: 99.863889 });
  });

  it("องศาซีกใต้และตะวันตกเป็นค่าลบ", () => {
    expect(parseLocationText(`33°52'00.0"S 70°30'00.0"W`)).toEqual({ latitude: -33.866667, longitude: -70.5 });
  });

  it("ไม่รับองศาที่นาทีเกิน 59", () => {
    expect(parseLocationText(`19°75'00.0"N 99°51'50.0"E`)).toBeNull();
  });

  it("อ่านพิกัดติดลบ", () => {
    expect(parseLocationText("-33.8688,151.2093")).toEqual({ latitude: -33.8688, longitude: 151.2093 });
  });

  it.each([
    "https://www.google.com/maps/place/Some+Place/data=!3m1!4b1",
    "https://www.google.com/maps?q=Central+World",
    "https://www.google.com/maps/@95,100,15z",
    "13.7563,200",
    "not a url",
    "",
  ])("คืน null สำหรับ %j", (text) => {
    expect(parseLocationText(text)).toBeNull();
  });
});

describe("isShortMapsLink", () => {
  it.each(["https://maps.app.goo.gl/AbC123", " https://goo.gl/maps/AbC123 "])("รับ %j", (link) => {
    expect(isShortMapsLink(link)).toBe(true);
  });

  it.each([
    "http://maps.app.goo.gl/AbC123",
    "https://goo.gl/AbC123",
    "https://maps.app.goo.gl/",
    "https://maps.app.goo.gl.evil.com/AbC123",
    "https://user@maps.app.goo.gl/AbC123",
    "https://maps.app.goo.gl:8443/AbC123",
    "13.7563,100.5018",
  ])("ไม่รับ %j", (link) => {
    expect(isShortMapsLink(link)).toBe(false);
  });
});
