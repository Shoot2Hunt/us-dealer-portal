"use client";

import { usePathname } from "next/navigation";

/** Renders its children except on the given paths (and the pages under them). */
export function HideOnPaths({ paths, children }: { paths: string[]; children: React.ReactNode }) {
  const pathname = usePathname();
  if (paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return children;
}
