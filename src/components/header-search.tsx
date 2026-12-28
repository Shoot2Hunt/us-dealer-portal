"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import type { CatalogItem } from "@/lib/catalog";
import { suggestItems } from "@/lib/item-suggest";
import { usd } from "@/lib/money";

const fetcher = async (url: string): Promise<{ items: CatalogItem[]; at: string }> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

/**
 * Header search icon. Opens a box under the header that suggests items as you type; Enter (or
 * "See all results") searches the inventory page (/inventory?q=…).
 */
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
      {open && <SearchBox input={input} onClose={() => setOpen(false)} />}
    </div>
  );
}

function SearchBox({ input, onClose }: { input: React.RefObject<HTMLInputElement | null>; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  /** The suggestion picked with the arrow keys; -1 = none, so Enter searches. */
  const [active, setActive] = useState(-1);
  // Same data (and cache) as the inventory page: only what this dealer may see, at their prices.
  const { data, error } = useSWR("/api/inventory", fetcher, { revalidateOnFocus: false });
  const suggestions = useMemo(() => suggestItems(data?.items ?? [], query), [data, query]);
  const typed = query.trim().length >= 2;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !suggestions.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      // Wraps through -1, the box itself.
      const n = suggestions.length + 1;
      setActive((a) => ((a + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
    } else if (e.key === "Enter" && suggestions[active]) {
      e.preventDefault();
      router.push(suggestions[active].href);
      onClose();
    }
  };

  return (
    <form
      id="header-search"
      action="/inventory"
      role="search"
      // On phones it spans the screen: anchored to the icon it would run off the left edge.
      className="absolute right-0 top-full z-50 mt-3 w-96 animate-pop-in max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto"
    >
      <input
        ref={input}
        type="search"
        name="q"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        placeholder="Search name, SKU or brand"
        aria-label="Search inventory"
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls="header-search-items"
        aria-activedescendant={active >= 0 ? `header-search-item-${active}` : undefined}
        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-fg shadow-lg focus:outline-none focus:ring-2 focus:ring-accent"
      />
      {typed && (
        <div className="mt-1.5 overflow-hidden rounded-md border border-line bg-surface text-sm text-fg shadow-lg">
          {suggestions.length > 0 ? (
            <ul id="header-search-items" role="listbox" aria-label="Matching items" className="max-h-[60vh] overflow-y-auto py-1">
              {suggestions.map(({ item, href, options }, i) => (
                <li key={`${item.store}:${item.productId}`} id={`header-search-item-${i}`} role="option" aria-selected={i === active}>
                  <Link
                    href={href}
                    tabIndex={-1}
                    onClick={onClose}
                    onMouseMove={() => active !== i && setActive(i)}
                    className={`flex items-center gap-3 px-3 py-2 ${i === active ? "bg-accent-soft" : ""}`}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded bg-panel">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.imageUrl} alt="" className="h-full w-full object-contain" />
                      ) : (
                        <span className="icon-[lucide--image] h-5 w-5 text-muted/50" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {[item.brandName, item.sku, options > 1 && `${options} options`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-medium">{item.dealerPrice !== null ? usd(item.dealerPrice) : "Call"}</span>
                      {!item.inStock && <span className="block text-xs text-red-700">Out of stock</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-3 py-3 text-muted">
              {data ? "No matching items." : error ? "Suggestions aren't available right now. Press Enter to search." : "Finding items…"}
            </p>
          )}
          {suggestions.length > 0 && (
            <button className="flex w-full items-center justify-between border-t border-line px-3 py-2 text-left font-medium text-accent hover:bg-panel">
              See all results
              <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </form>
  );
}
