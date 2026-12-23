"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import type { CatalogItem } from "@/lib/catalog";
import { flyToCart, useCart } from "@/components/cart";
import { SaveButton } from "@/components/saved-lists";
import { usd } from "@/lib/money";

/**
 * Shows the first `collapsed` pixels of its content behind a fade, with a "See all …" toggle.
 * No toggle when the content already fits.
 */
export function Expandable({ children, collapsed = 280, label }: { children: React.ReactNode; collapsed?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    if (box.current) setFits(box.current.scrollHeight <= collapsed + 40);
  }, [collapsed]);
  const clipped = !open && !fits;
  return (
    <div>
      <div ref={box} className="relative overflow-hidden" style={clipped ? { maxHeight: collapsed } : undefined}>
        {children}
        {clipped && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-surface to-transparent" aria-hidden="true" />}
      </div>
      {!fits && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline">
          {open ? "Show less" : label}
          <span className={`icon-[lucide--chevron-down] h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const hrefOf = (i: CatalogItem) => `/inventory/${i.store}/${i.productId}${i.variationId ? `?v=${i.variationId}` : ""}`;

/** "Similar items you might like": a row of cards that scrolls sideways, with arrows. */
export function SimilarItems({ items, subtitle }: { items: CatalogItem[]; subtitle: string }) {
  const row = useRef<HTMLUListElement>(null);
  const scroll = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.8, behavior: "smooth" });
  const arrow = "hidden h-10 w-10 items-center justify-center rounded-full border border-line bg-surface shadow-sm transition hover:border-accent hover:text-accent sm:flex";
  return (
    <section aria-labelledby="similar-title">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h2 id="similar-title" className="text-2xl font-bold">Similar items you might like</h2>
          <p className="text-sm text-muted">{subtitle}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={arrow} onClick={() => scroll(-1)} aria-label="Scroll back">
            <span className="icon-[lucide--chevron-left] h-5 w-5" aria-hidden="true" />
          </button>
          <button type="button" className={arrow} onClick={() => scroll(1)} aria-label="Scroll forward">
            <span className="icon-[lucide--chevron-right] h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <ul ref={row} className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-1 pb-3 [scrollbar-width:thin]">
        {items.map((i) => (
          <li key={i.id} className="w-56 shrink-0 snap-start">
            <SimilarCard item={i} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SimilarCard({ item }: { item: CatalogItem }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  const orderable = item.inStock && !item.restriction && item.dealerPrice !== null;
  return (
    <div className="flex h-full flex-col rounded-xl border border-line bg-surface p-3 transition hover:shadow-md">
      <Link href={hrefOf(item)} className="group block">
        <div className="aspect-square overflow-hidden rounded-lg bg-panel">
          {item.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.imageUrl} alt="" loading="lazy" className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-105" />
          ) : (
            <div className="flex h-full items-center justify-center text-muted/40">
              <span className="icon-[lucide--image] h-10 w-10" aria-hidden="true" />
            </div>
          )}
        </div>
        <p className="mt-2 text-xs text-muted">{item.brandName}</p>
        <p className="line-clamp-2 text-sm font-medium leading-snug group-hover:text-accent">{item.name}</p>
      </Link>
      <div className="mt-auto pt-2">
        <p className="flex items-baseline gap-1.5">
          <span className={`font-display text-lg font-bold ${item.compareAtPrice !== null ? "text-red-700" : ""}`}>{item.dealerPrice !== null ? usd(item.dealerPrice) : "Call"}</span>
          {item.compareAtPrice !== null && <span className="text-xs text-muted line-through">{usd(item.compareAtPrice)}</span>}
        </p>
        {!item.inStock && <p className="text-xs font-medium text-red-700">Out of stock</p>}
        <div className="mt-2 flex items-center gap-2">
          {orderable ? (
            <button
              type="button"
              className={`btn-accent flex-1 rounded-full py-1.5 text-sm ${added ? "from-green-500! to-green-700!" : ""}`}
              onClick={(e) => {
                cart.add(
                  { id: item.id, name: item.name, sku: item.sku, brandName: item.brandName, store: item.store, unitPrice: item.dealerPrice!, minQuantity: item.minQuantity, imageUrl: item.imageUrl },
                  item.minQuantity,
                );
                setAdded(true);
                setTimeout(() => setAdded(false), 1500);
                void flyToCart(e.currentTarget).then(cart.bump);
              }}
            >
              {added ? "Added" : item.minQuantity > 1 ? `Add ${item.minQuantity} to cart` : "Add to cart"}
            </button>
          ) : (
            <Link href={hrefOf(item)} className="btn flex-1 rounded-full py-1.5 text-center text-sm">
              View options
            </Link>
          )}
          <SaveButton item={item} />
        </div>
      </div>
    </div>
  );
}
