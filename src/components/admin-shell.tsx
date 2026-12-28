"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { currentHref, type AdminMenuItem } from "@/lib/admin-menu";

/** Remembers a collapsed menu. Read on the server (admin layout), so it never flashes open. */
export const FOLD_COOKIE = "admin-menu";

/** `onAccent`: on the current item, whose background can be as red as the badge. */
const Count = ({ n, label, onAccent = false }: { n?: number; label?: string; onAccent?: boolean }) =>
  n ? <span className={`rounded-full px-1.5 text-[10px] font-bold leading-4 ${onAccent ? "bg-white text-ink" : "bg-red-600 text-white"}`} aria-label={`${n} ${label ?? ""}`}>{n > 99 ? "99+" : n}</span> : null;

/**
 * The admin area's frame, like WordPress's: a dark menu down the left edge, the page on a light
 * gray background beside it. The current section's submenu is open; the others open to the side
 * on hover or keyboard focus. Small screens get a "Menu" button instead.
 */
export function AdminShell({ items, role, startFolded, children }: { items: AdminMenuItem[]; role: string; startFolded: boolean; children: React.ReactNode }) {
  const current = currentHref(items, usePathname(), useSearchParams());
  const [folded, setFolded] = useState(startFolded);
  const [open, setOpen] = useState(false);

  function fold() {
    const next = !folded;
    setFolded(next);
    document.cookie = `${FOLD_COOKIE}=${next ? "folded" : ""}; path=/; max-age=${next ? 31536000 : 0}; samesite=lax`;
  }

  return (
    <div data-admin-shell className="flex min-h-[calc(100dvh-2rem)] bg-panel max-lg:flex-col dark:bg-page">
      <aside className={`shrink-0 bg-[#1d2027] text-sm text-white ${folded ? "lg:w-12" : "lg:w-52"}`}>
        <button type="button" className="flex w-full items-center gap-2 px-4 py-3 font-medium lg:hidden" aria-expanded={open} aria-controls="admin-menu" onClick={() => setOpen(!open)}>
          <span className={`${open ? "icon-[lucide--x]" : "icon-[lucide--menu]"} h-4 w-4`} aria-hidden="true" /> Menu
        </button>
        <nav id="admin-menu" aria-label="Admin" className={`${open ? "" : "max-lg:hidden"} z-30 pb-4 lg:top-8 lg:py-3 lg:[@media(min-height:640px)]:sticky`}>
          <ul>
            {items.map((item) => {
              const here = item.href === current || item.children.some((c) => c.href === current);
              // The open submenu sits in the menu itself; the rest fly out beside it.
              const inline = here && !folded;
              return (
                <li key={item.title} className="group/item relative">
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={here && !item.children.length ? "page" : undefined}
                    title={folded && !item.children.length ? item.title : undefined}
                    className={`flex items-center gap-2.5 px-4 py-2 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white ${here ? "bg-accent font-semibold" : "text-white/85 hover:bg-black/40 hover:text-white group-focus-within/item:bg-black/40"}`}
                  >
                    <span className={`${item.icon} h-4 w-4 shrink-0`} aria-hidden="true" />
                    <span className={`flex-1 ${folded ? "lg:sr-only" : ""}`}>{item.title}</span>
                    {folded && !!item.badge && <span className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full max-lg:hidden ${here ? "bg-white" : "bg-red-600"}`} aria-hidden="true" />}
                    <span className={folded ? "lg:hidden" : ""}><Count n={item.badge} label={item.badgeLabel} onAccent={here} /></span>
                  </Link>
                  {item.children.length > 0 && (
                    <ul
                      className={
                        inline
                          ? "bg-black/30 py-1.5"
                          : `bg-[#2c3038] py-1.5 lg:absolute lg:left-full lg:top-0 lg:z-40 lg:hidden lg:w-48 lg:shadow-lg lg:group-focus-within/item:block lg:group-hover/item:block ${here ? "" : "max-lg:hidden"}`
                      }
                    >
                      {folded && <li className="px-4 py-1.5 font-semibold max-lg:hidden" aria-hidden="true">{item.title}</li>}
                      {item.children.map((c) => (
                        <li key={c.href}>
                          <Link
                            href={c.href}
                            onClick={() => setOpen(false)}
                            aria-current={c.href === current ? "page" : undefined}
                            className={`flex items-center justify-between gap-2 py-1.5 pr-3 hover:text-accent-light focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white ${inline ? "pl-[2.625rem]" : "pl-4 max-lg:pl-[2.625rem]"} ${c.href === current ? "font-semibold text-white" : "text-white/70"}`}
                          >
                            {c.title} <Count n={c.badge} label={c.badgeLabel} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={fold} aria-pressed={folded} title={folded ? "Expand menu" : undefined} className="mt-2 flex w-full items-center gap-2.5 px-4 py-2 text-white/60 hover:text-white max-lg:hidden">
            <span className={`${folded ? "icon-[lucide--panel-left-open]" : "icon-[lucide--panel-left-close]"} h-4 w-4 shrink-0`} aria-hidden="true" />
            <span className={folded ? "sr-only" : ""}>{folded ? "Expand menu" : "Collapse menu"}</span>
          </button>
          <p className={`px-4 pt-3 text-xs text-white/45 ${folded ? "lg:hidden" : ""}`}>{role}</p>
        </nav>
      </aside>
      <div className="min-w-0 flex-1 space-y-5 px-4 py-6 lg:px-6">{children}</div>
    </div>
  );
}
