import { redirect } from "next/navigation";

export const metadata = {
  title: "ร่วมงานกับเรา",
};

/** Ticket 09: public Careers page. See app/page.tsx's docstring. */
export default async function CareersPage() {
  redirect("/login");
}
