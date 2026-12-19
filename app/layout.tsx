import type { Metadata } from "next";
import { Geist_Mono, Prompt } from "next/font/google";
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
 * Ticket 06: the app starts in light mode. The `dark` class is rendered
 * server-side only when the signed-in Owner/Admin has chosen dark (their
 * stored `theme_preference`, see lib/theme.ts); the OS setting is ignored.
 *
 * The public routes (/, /about-us, /contact, /careers) are always light:
 * `proxy.ts` tags them with an `x-public-route` request header, and no
 * session is read for them.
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
  return (
    <html
      lang="th"
      data-site-theme={siteSettings.theme_preset}
      className={`${prompt.variable} ${geistMono.variable} h-full ${themeClass}`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
