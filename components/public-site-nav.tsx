import { getPublicSiteSettings } from "@/lib/company-settings";
import { PublicSiteNavClient } from "@/components/public-site-nav-client";

/**
 * Ticket 09: minimal shared nav for the four public routes, so a manual
 * smoke test (or a real visitor) can move between them. Light-mode-only
 * styling, same reasoning as components/public-page-content.tsx.
 */
export async function PublicSiteNav() {
  const settings = await getPublicSiteSettings();
  return <PublicSiteNavClient name={settings.company_name} logoUrl={settings.logo_url} />;
}
