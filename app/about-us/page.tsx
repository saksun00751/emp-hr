import { redirect } from "next/navigation";

export const metadata = {
  title: "เกี่ยวกับเรา",
};

/** Ticket 09: public About Us page. See app/page.tsx's docstring. */
export default async function AboutUsPage() {
  redirect("/login");
}
