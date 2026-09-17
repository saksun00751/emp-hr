import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { headers } from "next/headers";
import "./globals.css";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Emp-HR Back Office",
  description: "Employee and company operations workspace",
};

/**
 * Ticket 06: resolves the `<html>` element's dark-mode class from the
 * signed-in Owner/Admin's stored `theme_preference` (see lib/theme.ts),
 * so a returning account's choice renders correctly on the very first
 * paint, server-side — no flash of the wrong theme for a signed-in
 * visitor, no client round-trip needed.
 *
 * For a request with no stored preference — no session yet (/login), or
 * an account that has never toggled a preference — `storedPreference` is
 * `null` and the `beforeInteractive` script below decides the class
 * client-side from `prefers-color-scheme` instead, before first paint.
 * That preserves this scaffold's original OS-driven dark mode as the
 * fallback, per CONTEXT.md's "no preference set / use system default"
 * decision, rather than silently defaulting everyone to light.
 *
 * This is still the app's one root layout — ticket 09 (public website
 * rendering) did NOT split this into multiple root layouts, on purpose.
 * Instead it resolved the "public site must always render light,
 * regardless of OS preference" requirement with a more surgical fix:
 * `proxy.ts` (Next.js 16's renamed `middleware.ts`) tags every request to
 * one of the four fixed public routes (/, /about-us, /contact, /careers)
 * with an `x-public-route` request header, and this layout reads it via
 * `headers()` below to skip BOTH dark-mode paths for that request:
 *
 * 1. The `theme_preference` lookup above is skipped entirely for a public
 *    route, so `themeClass` stays `""` (light) no matter what account, if
 *    any, happens to be signed in on that browser.
 * 2. The `beforeInteractive` OS-fallback script is not rendered at all
 *    for a public route, so a visitor's OS `prefers-color-scheme: dark`
 *    never adds `.dark` to `<html>` client-side either — closing the
 *    exact gap this docstring used to call out as "ticket 09's job."
 *
 * See `proxy.ts`'s docstring and this ticket's `## Comments` in
 * .scratch/hr-back-office/issues/09-public-website-rendering.md for the
 * full rationale, including why a proxy-set header was chosen over
 * restructuring this file into multiple root layouts (lower risk: the
 * existing auth-based resolution for /login, /admin/*, /change-password
 * below is untouched, just short-circuited for the four public paths).
 */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const isPublicRoute = (await headers()).get("x-public-route") === "1";

  let storedPreference: "light" | "dark" | null = null;
  if (!isPublicRoute) {
    const supabase = await createServerActionSupabaseClient();
    const profile = await getCurrentProfile(supabase);
    storedPreference = profile?.theme_preference ?? null;
  }
  const themeClass = storedPreference === "dark" ? "dark" : "";

  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased ${themeClass}`}
      // The beforeInteractive OS-fallback script below intentionally
      // mutates this element's class (adds "dark") *before* React
      // hydrates, whenever there's no stored preference and the
      // visitor's OS is in dark mode -- the standard "prevent a flash of
      // the wrong theme" pattern used by next-themes and similar
      // libraries. That's a deliberate, known mismatch between the
      // server-rendered class and the post-hydration DOM, not a bug;
      // suppressHydrationWarning is the documented escape hatch for
      // exactly this case (https://react.dev/link/hydration-mismatch)
      // and is scoped to this one element/attribute only.
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        {!isPublicRoute && storedPreference === null && (
          <Script
            id="theme-system-fallback"
            strategy="beforeInteractive"
            dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }}
          />
        )}
        {children}
      </body>
    </html>
  );
}

const SYSTEM_THEME_SCRIPT = `
(function () {
  try {
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
      document.documentElement.classList.add("dark");
    }
  } catch (e) {}
})();
`;
