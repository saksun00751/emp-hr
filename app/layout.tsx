import type { Metadata } from "next";
import { Geist_Mono, Prompt } from "next/font/google";
import Script from "next/script";
import { headers } from "next/headers";
import "./globals.css";
import { getCurrentProfile } from "@/lib/auth";
import { createServerActionSupabaseClient } from "@/lib/supabase/action";
import { getPublicSiteSettings } from "@/lib/company-settings";
import { Toaster } from "@/components/ui/sonner";

// Prompt is not a variable font, so every weight the UI uses is listed.
const prompt = Prompt({
  variable: "--font-prompt",
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicSiteSettings();
  return {
    title: {
      default: settings.site_title,
      template: `%s | ${settings.site_title}`,
    },
    description: `เว็บไซต์ ${settings.company_name}`,
  };
}

/**
 * Ticket 06: resolves the `<html>` element's dark-mode class from the
 * signed-in Owner/Admin's stored `theme_preference` (see lib/theme.ts),
 * so a returning account's choice renders correctly on the very first
 * paint, server-side — no flash of the wrong theme for a signed-in
 * visitor, no client round-trip needed.
 *
 * For a request with no stored preference — no session yet (/login), or
 * an account that has never toggled a preference — the `beforeInteractive`
 * script below decides the class client-side from `prefers-color-scheme`
 * instead, before first paint. That preserves this scaffold's original
 * OS-driven dark mode as the fallback, per CONTEXT.md's "no preference
 * set / use system default" decision, rather than silently defaulting
 * everyone to light.
 *
 * This is still the app's one root layout — ticket 09 (public website
 * rendering) did NOT split this into multiple root layouts, on purpose.
 * Instead it resolved the "public site must always render light,
 * regardless of OS preference" requirement with a more surgical fix:
 * `proxy.ts` (Next.js 16's renamed `middleware.ts`) tags every request to
 * one of the four fixed public routes (/, /about-us, /contact, /careers)
 * with an `x-public-route` request header, and this layout reads it via
 * `headers()` below.
 *
 * The `<Script strategy="beforeInteractive">` element itself is always
 * rendered, on every route, full stop — it must never appear on some
 * pages and not others. A client-side transition within this one shared
 * root layout (e.g. the logout Server Action's `redirect("/login")`,
 * which swaps `/admin` for `/login` without a full document reload) does
 * not remount the root layout, so a Script that was conditionally
 * present on one route and absent on the next would have to be inserted
 * into an already-hydrated tree on that transition — which
 * `beforeInteractive` scripts don't support (they're only ever injected
 * during the initial document load) and React logs as "Encountered a
 * script tag while rendering React component." Route-dependent behavior
 * instead lives in `data-theme-source` on `<html>`, a plain attribute
 * that's safe to change across client-side transitions, which the
 * always-present, never-changing script body reads at runtime.
 */
export default async function RootLayout({ children }: LayoutProps<"/">) {
  const isPublicRoute = (await headers()).get("x-public-route") === "1";
  const siteSettings = await getPublicSiteSettings();

  let storedPreference: "light" | "dark" | null = null;
  if (!isPublicRoute) {
    const supabase = await createServerActionSupabaseClient();
    const profile = await getCurrentProfile(supabase);
    storedPreference = profile?.theme_preference ?? null;
  }
  const themeClass = storedPreference === "dark" ? "dark" : "";
  // "public" -> the script must never touch this route's forced-light html.
  // "stored" -> a preference already decided the class server-side; skip.
  // "system" -> no preference on record; the script applies the OS pref.
  const themeSource = isPublicRoute
    ? "public"
    : storedPreference
      ? "stored"
      : "system";

  return (
    <html
      lang="th"
      data-theme-source={themeSource}
      data-site-theme={siteSettings.theme_preset}
      className={`${prompt.variable} ${geistMono.variable} h-full ${themeClass}`}
      // The beforeInteractive OS-fallback script below intentionally
      // mutates this element's class (adds "dark") *before* React
      // hydrates, whenever `data-theme-source` is "system" and the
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
        <Script
          id="theme-system-fallback"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }}
        />
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}

const SYSTEM_THEME_SCRIPT = `
(function () {
  try {
    if (
      document.documentElement.dataset.themeSource === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    ) {
      document.documentElement.classList.add("dark");
    }
  } catch (e) {}
})();
`;
