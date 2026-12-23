"use client";

import { useEffect, useRef, useState } from "react";

/** Header search icon. Opens a box under the header that searches inventory (/inventory?q=…). */
export function HeaderSearch() {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="header-search"
        className="header-icon"
      >
        <span className="icon-[lucide--search] h-5 w-5" aria-hidden="true" />
        <span className="sr-only">Search inventory</span>
      </button>
      {open && (
        <form id="header-search" action="/inventory" role="search" className="absolute right-0 top-full z-50 mt-3 w-72 animate-pop-in">
          <input
            ref={input}
            type="search"
            name="q"
            placeholder="Search name, SKU or brand"
            aria-label="Search inventory"
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg shadow-lg focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </form>
      )}
    </div>
  );
}
