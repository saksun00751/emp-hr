import { getPublicPageBySlug } from "@/lib/website-content";
import { PublicPageContent } from "@/components/public-page-content";
import { PublicSiteNav } from "@/components/public-site-nav";

export const metadata = {
  title: "Careers - Emp-HR",
};

/** Ticket 09: public Careers page. See app/page.tsx's docstring. */
export default async function CareersPage() {
  const page = await getPublicPageBySlug("careers");

  return (
    <div className="flex flex-1 flex-col bg-white">
      <PublicSiteNav />
      <PublicPageContent page={page} />
    </div>
  );
}
