/**
 * Pure geofence/date logic for Attendance (CONTEXT.md: Clock In / Clock
 * Out), split out from lib/attendance.ts's I/O the same way
 * lib/employee-credentials.ts splits from lib/employees.ts — unit-tested
 * with no database involved.
 */

const EARTH_RADIUS_METERS = 6_371_000;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

/** Great-circle distance between two coordinates, in meters (haversine formula). */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));

  return EARTH_RADIUS_METERS * c;
}

/**
 * The Bangkok-local calendar date (`YYYY-MM-DD`) for a given instant.
 * Single-tenant, Thailand-only deployment (ADR-0002) — no per-Employee
 * timezone concept exists, so this is a fixed timezone, not configurable.
 */
export function bangkokDate(instant: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}
