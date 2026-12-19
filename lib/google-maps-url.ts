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

// Degrees-minutes-seconds, as in the path of a dropped-pin /maps/place/ link.
const DMS_PART = String.raw`(\d{1,3})°\s*([0-5]?\d)['′]\s*([0-5]?\d(?:\.\d+)?)["″]\s*`;
const DMS = new RegExp(`${DMS_PART}([NS])[\\s+,]*${DMS_PART}([EW])`);

// Order matters: !3d!4d is the place's pin, @ is only the screen centre.
const PIN_PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`, "g"),
  new RegExp(`[?&](?:q|query|ll)=[\\s+]*${NUM}\\s*,[\\s+]*${NUM}(?=[&#]|$)`, "g"),
  new RegExp(`/maps/(?:search|place)/${NUM},[\\s+]*${NUM}(?=[/?#]|$)`, "g"),
];

const FALLBACK_PATTERNS = [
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

function fromDms(degrees: string, minutes: string, seconds: string, hemisphere: string): number {
  const value = Number(degrees) + Number(minutes) / 60 + Number(seconds) / 3600;
  const signed = hemisphere === "S" || hemisphere === "W" ? -value : value;
  return Math.round(signed * 1e6) / 1e6;
}

function checked(latitude: number, longitude: number): Coordinates | null {
  return isValidCoordinates(latitude, longitude) ? { latitude, longitude } : null;
}

// Directions URLs repeat !3d!4d; the last match is the destination.
function lastMatch(text: string, patterns: RegExp[]): RegExpMatchArray | undefined {
  for (const pattern of patterns) {
    const match = [...text.matchAll(pattern)].at(-1);
    if (match) return match;
  }
}

export function parseLocationText(text: string): Coordinates | null {
  const decoded = decode(text);

  const pin = lastMatch(decoded, PIN_PATTERNS);
  if (pin) return checked(Number(pin[1]), Number(pin[2]));

  const dms = DMS.exec(decoded);
  if (dms) {
    return checked(fromDms(dms[1], dms[2], dms[3], dms[4]), fromDms(dms[5], dms[6], dms[7], dms[8]));
  }

  const fallback = lastMatch(decoded, FALLBACK_PATTERNS);
  return fallback ? checked(Number(fallback[1]), Number(fallback[2])) : null;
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
