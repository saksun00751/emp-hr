import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Ticket 09: marks requests to the public website's fixed routes so
 * app/layout.tsx -- this app's one root layout (see its own docstring) --
 * can tell it's rendering a public page and skip *both* of ticket 06's
 * dark-mode paths for it: the server-side `theme_preference` lookup and
 * the client-side `prefers-color-scheme` fallback script. See this
 * ticket's `## Comments` in
 * .scratch/hr-back-office/issues/09-public-website-rendering.md for the
 * full design-tension writeup; short version here:
 *
 * - Next.js 16 renamed `middleware.ts` to `proxy.ts` (same mechanism,
 *   new name -- see node_modules/next/dist/docs/01-app/03-api-reference/
 *   03-file-conventions/proxy.md); this is that file.
 * - `matcher` is the *exact* fixed public page list from ticket 08 (Home,
 *   About Us, Contact, Careers) as literal paths -- not a negative-match
 *   pattern excluding /admin, /login, /change-password. That means this
 *   proxy simply never runs for any admin-panel route, so ticket 06's
 *   auth-based theme resolution there is untouched by construction, not
 *   by a `pathname.startsWith` check that could rot if routes move.
 * - It sets a *request* header (`x-public-route`), not a response header:
 *   only a request header set via `NextResponse.next({ request: { headers
 *   } })` is visible to a Server Component's `headers()` call downstream
 *   -- a plain `response.headers.set(...)` would only reach the browser,
 *   not app/layout.tsx.
 */
export function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-public-route", "1");

  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  matcher: ["/", "/about-us", "/contact", "/careers"],
};
