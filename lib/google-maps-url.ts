/**
 * Worksite spec (grill, 2026-09-17; CONTEXT.md: Worksite): parses a
 * latitude/longitude pair out of a Google Maps URL an Admin pastes in.
 * Deliberately narrow — only the `@lat,lng,zoom` link format (what a
 * normal "copy link" from Google Maps produces when centered on a point)
 * is supported. `?q=lat,lng` links and place-ID links are rejected rather
 * than guessed at; see CONTEXT.md's decisions log for why.
 */

const AT_LAT_LNG_PATTERN = /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,|\/|$)/;

export interface ParsedCoordinates {
  latitude: number;
  longitude: number;
}

export function parseGoogleMapsUrl(url: string): ParsedCoordinates | null {
  const match = url.match(AT_LAT_LNG_PATTERN);
  if (!match) {
    return null;
  }

  const latitude = Number(match[1]);
  const longitude = Number(match[2]);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  if (latitude < -90 || latitude > 90) {
    return null;
  }
  if (longitude < -180 || longitude > 180) {
    return null;
  }

  return { latitude, longitude };
}
