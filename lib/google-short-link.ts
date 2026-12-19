import { isShortMapsLink, parseLocationText, type Coordinates } from "./google-maps-url";

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 5_000;

// The server fetches what an admin pasted, so every hop is allow-listed.
function isAllowedTarget(url: URL): boolean {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  const host = url.hostname;
  return host === "google.com" || host.endsWith(".google.com") || isShortMapsLink(url.href);
}

/** Follows a Google Maps share link until a redirect target carries coordinates. */
export async function resolveShortMapsLink(
  link: string,
  fetcher: typeof fetch = fetch
): Promise<Coordinates | null> {
  if (!isShortMapsLink(link)) return null;

  let current = new URL(link.trim());
  const signal = AbortSignal.timeout(TIMEOUT_MS);

  try {
    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      const response = await fetcher(current, { redirect: "manual", signal });
      await response.body?.cancel();

      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location) return null;

      const next = new URL(location, current);
      if (!isAllowedTarget(next)) return null;

      const found = parseLocationText(next.href);
      if (found) return found;
      current = next;
    }
  } catch {
    return null;
  }

  return null;
}
