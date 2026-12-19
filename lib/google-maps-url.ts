/**
 * Worksite location input (CONTEXT.md: Worksite): reads a latitude/longitude
 * pair out of pasted text -- plain coordinates or a full Google Maps URL.
 * Pure; short links need the server (lib/google-short-link.ts).
 */
export interface Coordinates {
  latitude: number;
  longitude: number;
}

const NUM = String.raw`(-?\d{1,3}(?:\.\d+)?)`;

// Order matters: !3d!4d is the place's pin, @ is only the screen centre.
const PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`, "g"),
  new RegExp(`[?&](?:q|query|ll)=[\\s+]*${NUM}\\s*,[\\s+]*${NUM}(?=[&#]|$)`, "g"),
  new RegExp(`/maps/(?:search|place)/${NUM},[\\s+]*${NUM}(?=[/?#]|$)`, "g"),
  new RegExp(`@${NUM},${NUM}(?=,|/|\\?|$)`, "g"),
  new RegExp(`^\\s*\\(?\\s*${NUM}\\s*,\\s*${NUM}\\s*\\)?\\s*$`, "g"),
];

export function isValidCoordinates(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180
  );
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function parseLocationText(text: string): Coordinates | null {
  const decoded = decode(text);

  for (const pattern of PATTERNS) {
    // Directions URLs repeat !3d!4d; the last one is the destination.
    const match = [...decoded.matchAll(pattern)].at(-1);
    if (!match) continue;

    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    return isValidCoordinates(latitude, longitude) ? { latitude, longitude } : null;
  }

  return null;
}

/** True for the share links that carry no coordinates and must be followed. */
export function isShortMapsLink(text: string): boolean {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  if (url.hostname === "maps.app.goo.gl") return url.pathname.length > 1;
  return url.hostname === "goo.gl" && url.pathname.startsWith("/maps/");
}
