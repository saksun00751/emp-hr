import { redirect } from "next/navigation";

export const metadata = {
  title: "Home - Emp-HR",
};

/**
 * Ticket 09: public Home page -- replaces the `create-next-app` scaffold
 * that used to live at this route (see git history for the original
 * content). No authentication required: `getPublicPageBySlug` bypasses
 * the `website_content:read` permission gate entirely and doesn't depend
 * on the visitor's session at all -- see that function's docstring in
 * lib/website-content.ts. Always renders light regardless of the
 * visitor's OS theme or any admin's stored preference -- see
 * app/layout.tsx and proxy.ts for how.
 */
export default async function HomePage() {
  redirect("/login");
}
