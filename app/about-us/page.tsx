import { redirect } from "next/navigation";

export const metadata = {
  title: "About Us - Emp-HR",
};

/** Ticket 09: public About Us page. See app/page.tsx's docstring. */
export default async function AboutUsPage() {
  redirect("/login");
}
