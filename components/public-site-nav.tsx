import Link from "next/link";

/**
 * Ticket 09: minimal shared nav for the four public routes, so a manual
 * smoke test (or a real visitor) can move between them. Light-mode-only
 * styling, same reasoning as components/public-page-content.tsx.
 */
const PUBLIC_NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about-us", label: "About Us" },
  { href: "/contact", label: "Contact" },
  { href: "/careers", label: "Careers" },
];

export function PublicSiteNav() {
  return (
    <header className="border-b border-zinc-200 bg-white">
      <nav className="mx-auto flex w-full max-w-3xl items-center gap-6 px-6 py-4 text-sm font-medium text-zinc-700">
        {PUBLIC_NAV_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className="hover:text-zinc-950">
            {link.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
