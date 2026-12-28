"use client";

import { usePathname } from "next/navigation";

/** Renders its children except on the given paths (and the pages under them). */
export function HideOnPaths({ paths, children }: { paths: string[]; children: React.ReactNode }) {
  return useOnPaths(paths) ? null : children;
}

/** The opposite: only on the given paths. */
export function ShowOnPaths({ paths, children }: { paths: string[]; children: React.ReactNode }) {
  return useOnPaths(paths) ? children : null;
}

function useOnPaths(paths: string[]) {
  const pathname = usePathname();
  return paths.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
