import { redirect } from "next/navigation";

export const metadata = {
  title: "Contact - Emp-HR",
};

/** Ticket 09: public Contact page. See app/page.tsx's docstring. */
export default async function ContactPage() {
  redirect("/login");
}
