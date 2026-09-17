import { describe, expect, it } from "vitest";
import { isExpiringSoonOrPast } from "@/lib/vehicle-expiry";

/**
 * Company Vehicles spec: fast, pure unit tests for the expiry-warning
 * comparison — no database, no I/O. Fixed dates throughout, never
 * `Date.now()`, so these never become time-bomb tests.
 */

describe("isExpiringSoonOrPast", () => {
  const today = new Date("2026-09-17T00:00:00Z");

  it("returns false for a date more than 30 days away", () => {
    expect(isExpiringSoonOrPast("2026-11-01", today)).toBe(false);
  });

  it("returns true for a date exactly 30 days away", () => {
    expect(isExpiringSoonOrPast("2026-10-17", today)).toBe(true);
  });

  it("returns true for a date within 30 days", () => {
    expect(isExpiringSoonOrPast("2026-09-25", today)).toBe(true);
  });

  it("returns true for a date that has already passed", () => {
    expect(isExpiringSoonOrPast("2026-09-01", today)).toBe(true);
  });

  it("returns true for today itself", () => {
    expect(isExpiringSoonOrPast("2026-09-17", today)).toBe(true);
  });

  it("returns false for null (no expiry date on file)", () => {
    expect(isExpiringSoonOrPast(null, today)).toBe(false);
  });
});
