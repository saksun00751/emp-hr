"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SiteLogo } from "@/components/site-logo";

const LINKS = [{ href: "/", label: "หน้าแรก" }, { href: "/about-us", label: "เกี่ยวกับเรา" }, { href: "/contact", label: "ติดต่อเรา" }, { href: "/careers", label: "ร่วมงานกับเรา" }];

export function PublicSiteNavClient({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const pathname = usePathname();
  return <header className="border-b border-primary/20 bg-secondary/60 shadow-[0_1px_8px_color-mix(in_oklch,var(--primary)_8%,transparent)]"><nav className="mx-auto flex w-full max-w-3xl items-center gap-2 overflow-x-auto px-4 py-3 text-sm font-medium text-secondary-foreground sm:gap-3 sm:px-6"><Link href="/" className="mr-auto flex min-h-11 shrink-0 items-center gap-2 rounded-lg pr-3 font-semibold text-foreground transition hover:text-primary"><SiteLogo logoUrl={logoUrl} name={name} size={32} />{name}</Link>{LINKS.map((link)=>{const active=pathname===link.href;return <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined} className={`flex min-h-11 shrink-0 items-center rounded-lg px-3 transition ${active ? "bg-primary text-primary-foreground" : "hover:bg-primary/10 hover:text-primary"}`}>{link.label}</Link>})}</nav></header>;
}
