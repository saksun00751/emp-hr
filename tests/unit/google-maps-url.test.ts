import { describe, expect, it } from "vitest";
import { parseGoogleMapsUrl } from "@/lib/google-maps-url";

/**
 * Worksite spec (grill, 2026-09-17; CONTEXT.md: Worksite): fast, pure unit
 * tests for the Google Maps URL parser — no database, no I/O. Only the
 * `@lat,lng,zoom` link format is supported; every other shape is rejected.
 */

describe("parseGoogleMapsUrl", () => {
  it("parses a bare @lat,lng,zoom URL", () => {
    const result = parseGoogleMapsUrl("https://www.google.com/maps/@13.7563,100.5018,15z");
    expect(result).toEqual({ latitude: 13.7563, longitude: 100.5018 });
  });

  it("parses an @lat,lng,zoom URL preceded by a place path segment", () => {
    const result = parseGoogleMapsUrl(
      "https://www.google.com/maps/place/Bangkok/@13.7563,100.5018,17z/data=!3m1!4b1"
    );
    expect(result).toEqual({ latitude: 13.7563, longitude: 100.5018 });
  });

  it("parses negative latitude/longitude", () => {
    const result = parseGoogleMapsUrl("https://www.google.com/maps/@-33.8688,151.2093,12z");
    expect(result).toEqual({ latitude: -33.8688, longitude: 151.2093 });
  });

  it("rejects a ?q=lat,lng URL (unsupported format)", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps?q=13.7563,100.5018")).toBeNull();
  });

  it("rejects a place-ID URL with no @lat,lng segment", () => {
    expect(
      parseGoogleMapsUrl("https://www.google.com/maps/place/Some+Place/data=!3m1!4b1")
    ).toBeNull();
  });

  it("rejects a latitude out of range", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/@95.0000,100.0000,15z")).toBeNull();
  });

  it("rejects a longitude out of range", () => {
    expect(parseGoogleMapsUrl("https://www.google.com/maps/@13.7563,200.0000,15z")).toBeNull();
  });

  it("rejects a non-URL string", () => {
    expect(parseGoogleMapsUrl("not a url")).toBeNull();
  });

  it("rejects an empty string", () => {
    expect(parseGoogleMapsUrl("")).toBeNull();
  });
});
