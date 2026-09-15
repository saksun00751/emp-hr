import { getPublicPageBySlug } from "@/lib/website-content";
import { PublicPageContent } from "@/components/public-page-content";
import { PublicSiteNav } from "@/components/public-site-nav";

export const metadata = {
  title: "About Us - Emp-HR",
};

/** Ticket 09: public About Us page. See app/page.tsx's docstring. */
export default async function AboutUsPage() {
  const page = await getPublicPageBySlug("about-us");

  return (
    <div className="flex flex-1 flex-col bg-white">
      <PublicSiteNav />
      <PublicPageContent page={page} />
    </div>
  );
}
