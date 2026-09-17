import { redirect } from "next/navigation";

export const metadata = {
  title: "Careers - Emp-HR",
};

/** Ticket 09: public Careers page. See app/page.tsx's docstring. */
export default async function CareersPage() {
  redirect("/login");
}
