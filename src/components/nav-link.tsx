"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Header link that marks itself current (accent underline) on its section's pages. */
export function NavLink({ href, className = "nav-link", exact = false, children }: { href: string; className?: string; exact?: boolean; children: React.ReactNode }) {
  const pathname = usePathname();
  // `exact`: only this page itself, not pages under it (e.g. the admin home vs /admin/orders).
  const active = pathname === href || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Link href={href} className={className} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}
