"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition, ViewTransition } from "react";
import type { ProductDetail, ProductVariant } from "@/lib/catalog";
import { flyToCart, useCart } from "@/components/cart";
import { usd } from "@/lib/money";
import { SaveButton } from "@/components/saved-lists";
import { categoryLabel } from "../../filters";
import { toggleStockAlert } from "./actions";
import { showToast } from "@/components/toaster";
import { OFF_MSG, ON_MSG } from "@/components/watch-button";

type Props = {
  product: Omit<ProductDetail, "description" | "shortDescription"> & { shortDescriptionHtml: string | null; hasDescription: boolean; descriptionExcerpt: string | null };
  initialVariantId: number;
  /** Variation ids (0 = simple product) with a pending "Notify me" alert. */
  alertVariationIds: number[];
  /** This dealer's past orders of the product, if any. */
  history: { orders: number; units: number; lastOrdered: string } | null;
};

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * The top of the product page, in three columns on wide screens: gallery (thumbnails down the
 * side), product info with the option picker, and a buy box that stays in view while scrolling.
 */
export function ProductView({ product, initialVariantId, alertVariationIds, history }: Props) {
  const { variants } = product;
  const [selectedId, setSelectedId] = useState(initialVariantId);
  const [alerts, setAlerts] = useState(alertVariationIds);
  const setAlert = (variationId: number, on: boolean) =>
    setAlerts((cur) => (on ? [...new Set([...cur, variationId])] : cur.filter((v) => v !== variationId)));
  const variant = variants.find((v) => v.id === selectedId) ?? variants[0]!;

  const images = useMemo(
    () => [...new Set([variant.imageUrl, ...product.images].filter((x): x is string => Boolean(x)))],
    [variant.imageUrl, product.images],
  );
  const [activeImage, setActiveImage] = useState<string | null>(null);
  const shown = activeImage && images.includes(activeImage) ? activeImage : images[0] ?? null;

  const [qty, setQty] = useState(variant.minQuantity);

  const select = (v: ProductVariant) => {
    setSelectedId(v.id);
    setActiveImage(v.imageUrl); // jump to the variant's own photo
    setQty(v.minQuantity);
    // Keep ?v= in step so the page can be shared or reloaded on this option.
    const url = new URL(window.location.href);
    if (v.variationId) url.searchParams.set("v", String(v.variationId));
    else url.searchParams.delete("v");
    window.history.replaceState(null, "", url);
  };

  const category = product.categories[0];

  return (
    <div className="grid gap-8 lg:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_21rem] xl:gap-10">
      <div className="lg:row-span-2 xl:row-span-1">
        <Gallery images={images} shown={shown} onPick={setActiveImage} name={product.name} morphName={`product-img-${variant.id}`} />
      </div>

      {/* Product info */}
      <div className="min-w-0 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {variant.featured && (
              <span className="inline-flex items-center gap-1 rounded bg-accent px-2 py-0.5 text-xs font-bold text-white">
                <span className="icon-[lucide--star] h-3 w-3" aria-hidden="true" /> Featured
              </span>
            )}
            {history && (
              <span className="inline-flex items-center gap-1 rounded bg-ink px-2 py-0.5 text-xs font-bold text-white">
                <span className="icon-[lucide--repeat] h-3 w-3" aria-hidden="true" /> One of your usuals
              </span>
            )}
            {category && (
              <Link href={`/inventory?cat=${encodeURIComponent(category)}`} transitionTypes={["nav-back"]} className="text-accent hover:underline">
                In {categoryLabel(category)}
              </Link>
            )}
          </div>
          <Link
            href={`/inventory?brand=${encodeURIComponent(product.store)}`}
            transitionTypes={["nav-back"]}
            className="inline-block text-sm text-muted underline-offset-2 hover:text-accent hover:underline"
            // Brand color from Sanity (validated #rrggbb) tints the link when set.
            style={product.brandColor ? { color: `color-mix(in oklab, ${product.brandColor} 80%, black)` } : undefined}
          >
            Visit the {product.brandName} store
          </Link>
          <h1 className="text-2xl font-bold leading-tight sm:text-3xl">{product.name}</h1>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span>
              SKU: <span className="font-mono font-medium text-fg">{variant.sku ?? "—"}</span>
            </span>
            {variants.length > 1 && (
              <span>
                Option: <span className="font-medium text-fg">{variant.label}</span>
              </span>
            )}
            <span>
              Brand: <span className="font-medium text-fg">{product.brandName}</span>
            </span>
          </p>
        </div>

        {variants.length > 1 && <VariantPicker variants={variants} selected={variant} onSelect={select} />}

        {variant.restriction && (
          <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            <span className="icon-[lucide--shield-alert] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {variant.restriction}
          </p>
        )}
        {variant.dealerNote && (
          <p className="flex items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-dark">
            <span className="icon-[lucide--info] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {variant.dealerNote}
          </p>
        )}

        {(product.shortDescriptionHtml || product.descriptionExcerpt) && (
          // Open by default: the key points, right by the picker, without scrolling.
          <details open className="group rounded-xl border border-line bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
              Key item features
              <span className="icon-[lucide--chevron-down] h-5 w-5 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="border-t border-line px-4 py-3">
              {product.shortDescriptionHtml ? (
                <div className="prose-content text-sm" dangerouslySetInnerHTML={{ __html: product.shortDescriptionHtml }} />
              ) : (
                <p className="text-sm leading-relaxed">{product.descriptionExcerpt}</p>
              )}
              {product.hasDescription && (
                <a href="#description" className="mt-2 inline-block text-sm text-accent underline-offset-2 hover:underline">
                  View all item details
                </a>
              )}
            </div>
          </details>
        )}

        {product.specs.length > 0 && (
          <details className="group rounded-xl border border-line bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
              Specs
              <span className="icon-[lucide--chevron-down] h-5 w-5 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <dl className="divide-y divide-line border-t border-line px-4 text-sm">
              {product.specs.slice(0, 6).map((s) => (
                <div key={s.name} className="flex gap-4 py-2">
                  <dt className="w-2/5 shrink-0 text-muted">{s.name}</dt>
                  <dd className="font-medium">{s.value}</dd>
                </div>
              ))}
            </dl>
            {product.specs.length > 6 && (
              <a href="#specs" className="block border-t border-line px-4 py-2 text-sm text-accent hover:underline">
                See all {product.specs.length} specifications
              </a>
            )}
          </details>
        )}
      </div>

      {/* Buy box */}
      <aside className="lg:col-start-2 xl:col-start-3 xl:row-start-1">
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-md shadow-ink/5 xl:sticky xl:top-24">
          <Price variant={variant} />

          <div className="flex flex-wrap items-center gap-2">
            <StockBadge variant={variant} />
            {variant.minQuantity > 1 && <span className="badge bg-panel text-muted">Minimum order: {variant.minQuantity}</span>}
          </div>

          <AddToCart
            image={variant.imageUrl ?? images[0] ?? null}
            variant={variant}
            qty={qty}
            setQty={setQty}
            alertOn={alerts.includes(variant.variationId)}
            onAlertChange={(on) => setAlert(variant.variationId, on)}
          />

          {history && (
            <div className="flex items-start gap-3 rounded-lg bg-accent-soft/60 px-3 py-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface text-accent shadow-sm">
                <span className="icon-[lucide--repeat] h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-sm">
                <span className="font-semibold text-accent-dark">You&apos;ve ordered this {history.orders === 1 ? "once" : `${history.orders} times`}</span>
                <br />
                <span className="text-muted">
                  {history.units.toLocaleString()} units · last on {dateFmt.format(new Date(history.lastOrdered))}
                </span>
                <br />
                <Link href="/account?tab=frequent" className="text-accent hover:underline">
                  Your frequently purchased items
                </Link>
              </p>
            </div>
          )}

          <ul className="space-y-2.5 border-t border-line pt-4 text-sm">
            <li className="flex items-center gap-2.5">
              <span className="icon-[lucide--store] h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <span>
                Sold and shipped by <span className="font-semibold">{product.brandName}</span>
              </span>
            </li>
            {product.productUrl && (
              <li className="flex items-center gap-2.5">
                <span className="icon-[lucide--globe] h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <a href={product.productUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline-offset-2 hover:underline">
                  View on the {product.brandName} site
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            )}
            <li className="flex items-center gap-2.5">
              <span className="icon-[lucide--message-circle-question] h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <Link href="/contact" className="text-accent underline-offset-2 hover:underline">
                Questions about this item?
              </Link>
            </li>
          </ul>
        </div>
      </aside>

      {variants.length > 1 && (
        <section className="lg:col-span-2 xl:col-span-3">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <span className="icon-[lucide--layers] h-5 w-5 text-accent" aria-hidden="true" /> All options
          </h2>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="bg-linear-to-r from-panel to-accent-soft/60 text-left font-display text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-3 py-2">Option</th>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Stock</th>
                  <th className="px-3 py-2 text-right">Retail</th>
                  <th className="px-3 py-2 text-right">Dealer</th>
                </tr>
              </thead>
              <tbody>
                {variants.map((v) => (
                  <tr
                    key={v.id}
                    // The whole row is clickable; the button inside makes it keyboard-reachable (its click bubbles here).
                    onClick={() => {
                      select(v);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className={`cursor-pointer border-t border-line transition-colors ${v.id === variant.id ? "bg-accent-soft" : "hover:bg-accent-soft/40"}`}
                  >
                    <td className="px-3 py-2">
                      <button type="button" aria-pressed={v.id === variant.id} className="text-left font-medium hover:text-accent">
                        {v.label}
                      </button>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-muted">{v.sku ?? "—"}</td>
                    <td className="px-3 py-2"><StockBadge variant={v} /></td>
                    <td className="px-3 py-2 text-right text-muted">{v.retailPrice !== null ? usd(v.retailPrice) : "—"}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {v.dealerPrice !== null ? <span className={v.compareAtPrice !== null ? "text-red-700" : undefined}>{usd(v.dealerPrice)}</span> : "—"}
                      {v.compareAtPrice !== null && <span className="ml-1.5 text-xs font-normal text-muted line-through">{usd(v.compareAtPrice)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/** How many thumbnails fit down the side before the last becomes "+N View all". */
const THUMBS = 6;

function Gallery({ images, shown, onPick, name, morphName }: { images: string[]; shown: string | null; onPick: (src: string) => void; name: string; morphName: string }) {
  // Hover-to-zoom: the image scales up around the pointer.
  const [origin, setOrigin] = useState<string | null>(null);
  // The first photo arrives via the page-transition morph; only later switches fade in.
  const [firstShown] = useState(shown);
  const [viewer, setViewer] = useState(false);
  const index = shown ? images.indexOf(shown) : -1;
  const step = (d: number) => images.length > 1 && onPick(images[(index + d + images.length) % images.length]!);
  const overflow = images.length > THUMBS;
  const thumbs = overflow ? images.slice(0, THUMBS - 1) : images;

  const roundBtn = "flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-fg shadow-sm transition hover:border-accent hover:text-accent active:scale-95";

  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row">
      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 sm:w-18 sm:shrink-0 sm:flex-col sm:overflow-visible sm:pb-0">
          {thumbs.map((src, i) => (
            <button
              key={src}
              type="button"
              onClick={() => onPick(src)}
              onMouseEnter={() => onPick(src)}
              aria-label={`Show image ${i + 1}`}
              aria-current={src === shown}
              className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-panel transition duration-150 sm:h-18 sm:w-18 ${src === shown ? "border-accent shadow-md shadow-accent/20" : "border-line hover:border-muted"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
          {overflow && (
            <button
              type="button"
              onClick={() => setViewer(true)}
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-lg bg-ink text-white transition hover:bg-ink-soft sm:h-18 sm:w-18"
            >
              <span className="text-lg font-bold leading-none">+{images.length - thumbs.length}</span>
              <span className="mt-1 text-[11px] font-semibold">View all</span>
            </button>
          )}
        </div>
      )}

      <div
        className="group relative aspect-square min-w-0 flex-1 overflow-hidden rounded-xl border border-line bg-panel"
        onMouseMove={(e) => {
          if ((e.target as HTMLElement).closest("button")) return setOrigin(null);
          const r = e.currentTarget.getBoundingClientRect();
          setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
        }}
        onMouseLeave={() => setOrigin(null)}
      >
        {shown ? (
          // Same name as the inventory thumbnail, so the photo morphs between the two pages.
          <ViewTransition name={morphName} share="morph" default="none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={shown}
              src={shown}
              alt={name}
              onClick={() => setViewer(true)}
              style={{ transformOrigin: origin ?? "center" }}
              className={`h-full w-full cursor-zoom-in object-contain p-4 transition-transform duration-300 ${shown !== firstShown ? "animate-fade-in" : ""} ${origin ? "scale-[1.8]" : ""}`}
            />
          </ViewTransition>
        ) : (
          <div className="flex h-full items-center justify-center text-muted/40">
            <span className="icon-[lucide--image] h-20 w-20" aria-hidden="true" />
          </div>
        )}

        {/* Share and full-screen buttons, top right. */}
        <div className="absolute right-3 top-3 flex flex-col gap-2">
          <ShareButton className={roundBtn} name={name} />
          {shown && (
            <button type="button" onClick={() => setViewer(true)} className={roundBtn} aria-label="View full screen" title="View full screen">
              <span className="icon-[lucide--zoom-in] h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {images.length > 1 && (
          <>
            <button type="button" onClick={() => step(-1)} className={`${roundBtn} absolute left-3 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100`} aria-label="Previous image">
              <span className="icon-[lucide--chevron-left] h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => step(1)} className={`${roundBtn} absolute right-3 top-1/2 -translate-y-1/2`} aria-label="Next image">
              <span className="icon-[lucide--chevron-right] h-5 w-5" aria-hidden="true" />
            </button>
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink/70 px-2.5 py-0.5 text-xs font-medium text-white tabular-nums">
              {index + 1} / {images.length}
            </span>
          </>
        )}
      </div>

      {viewer && shown && <Viewer images={images} index={Math.max(0, index)} onPick={onPick} onClose={() => setViewer(false)} name={name} />}
    </div>
  );
}

/** Full-screen photo viewer: arrows or ←/→ to move, Esc or the backdrop to close. */
function Viewer({ images, index, onPick, onClose, name }: { images: string[]; index: number; onPick: (src: string) => void; onClose: () => void; name: string }) {
  const go = useCallback((d: number) => onPick(images[(index + d + images.length) % images.length]!), [images, index, onPick]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [go, onClose]);

  const btn = "flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20";
  return (
    <div role="dialog" aria-modal="true" aria-label={`${name} photos`} className="fixed inset-0 z-100 flex animate-fade-in flex-col bg-ink/95 p-4" onClick={onClose}>
      <div className="flex items-center justify-between text-white" onClick={(e) => e.stopPropagation()}>
        <p className="truncate text-sm font-medium">
          {name} <span className="text-white/60 tabular-nums">· {index + 1} / {images.length}</span>
        </p>
        <button type="button" onClick={onClose} className={btn} aria-label="Close" autoFocus>
          <span className="icon-[lucide--x] h-6 w-6" aria-hidden="true" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center gap-4 py-4">
        {images.length > 1 && (
          <button type="button" onClick={(e) => (e.stopPropagation(), go(-1))} className={btn} aria-label="Previous image">
            <span className="icon-[lucide--chevron-left] h-7 w-7" aria-hidden="true" />
          </button>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={images[index]} src={images[index]} alt={name} onClick={(e) => e.stopPropagation()} className="max-h-full min-w-0 max-w-full animate-fade-in rounded-lg bg-white object-contain p-4" />
        {images.length > 1 && (
          <button type="button" onClick={(e) => (e.stopPropagation(), go(1))} className={btn} aria-label="Next image">
            <span className="icon-[lucide--chevron-right] h-7 w-7" aria-hidden="true" />
          </button>
        )}
      </div>
      {images.length > 1 && (
        <div className="flex justify-center gap-2 overflow-x-auto pb-1" onClick={(e) => e.stopPropagation()}>
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              onClick={() => onPick(src)}
              aria-label={`Show image ${i + 1}`}
              aria-current={i === index}
              className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-white transition ${i === index ? "border-accent" : "border-transparent opacity-60 hover:opacity-100"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Share sheet where the browser has one, otherwise copies the link. */
function ShareButton({ className, name }: { className: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-label={copied ? "Link copied" : "Share"}
      title={copied ? "Link copied" : "Share"}
      onClick={async () => {
        const url = window.location.href;
        try {
          if (navigator.share && window.matchMedia("(pointer: coarse)").matches) await navigator.share({ title: name, url });
          else {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }
        } catch {
          // Cancelled share sheet, or no clipboard access: nothing to do.
        }
      }}
    >
      <span className={`${copied ? "icon-[lucide--check] text-green-600" : "icon-[lucide--share]"} h-5 w-5`} aria-hidden="true" />
    </button>
  );
}

/** "$1,199.00" → big dollars, small raised cents. */
function BigPrice({ value, className }: { value: number; className: string }) {
  const [whole, cents] = usd(value).split(".");
  return (
    <span className={`inline-flex items-start font-display font-bold leading-none ${className}`}>
      {whole}
      {cents && <span className="ml-0.5 mt-1 text-[0.45em]">{cents}</span>}
    </span>
  );
}

function Price({ variant }: { variant: ProductVariant }) {
  const { dealerPrice, retailPrice, compareAtPrice, priceReason } = variant;
  const onSale = dealerPrice !== null && compareAtPrice !== null && priceReason?.kind !== "tier";
  const saving = dealerPrice !== null && compareAtPrice ? compareAtPrice - dealerPrice : 0;
  const offRetail = dealerPrice !== null && retailPrice ? Math.round((1 - dealerPrice / retailPrice) * 100) : 0;
  return (
    <div key={variant.id} className="animate-fade-up space-y-1.5">
      {onSale && (
        <span className="inline-flex animate-pop-in items-center gap-1 rounded bg-red-600 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
          <span className="icon-[lucide--badge-percent] h-3.5 w-3.5" aria-hidden="true" /> {priceReason?.kind === "promotion" ? "Promo" : "Sale"}
        </span>
      )}
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Your dealer price</p>
      {dealerPrice !== null ? (
        <BigPrice value={dealerPrice} className={`text-4xl ${onSale ? "text-red-700" : "text-fg"}`} />
      ) : (
        <p className="font-display text-2xl font-bold">Call for pricing</p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {saving > 0 ? (
          <span className="rounded bg-green-600 px-1.5 py-0.5 text-sm font-bold text-white">Save {usd(saving)}</span>
        ) : (
          offRetail > 0 && <span className="rounded bg-green-600 px-1.5 py-0.5 text-sm font-bold text-white">Save {offRetail}%</span>
        )}
        {compareAtPrice !== null && <span className="text-muted">Was <span className="line-through">{usd(compareAtPrice)}</span></span>}
      </div>
      {retailPrice !== null && dealerPrice !== null && <p className="text-xs text-muted">Retail value: {usd(retailPrice)}</p>}
      {priceReason && (
        <p className="flex items-center gap-1 text-xs font-medium text-accent">
          <span className={`${priceReason.kind === "tier" ? "icon-[lucide--award]" : "icon-[lucide--tag]"} h-3.5 w-3.5`} aria-hidden="true" />
          {priceReason.kind === "tier" ? `${priceReason.label} applied` : priceReason.kind === "promotion" ? `Promotion: ${priceReason.label}` : "Sale price"}
        </p>
      )}
    </div>
  );
}

function StockBadge({ variant }: { variant: ProductVariant }) {
  if (!variant.inStock) return <span className="badge bg-red-50 text-red-700">Out of stock</span>;
  if (variant.stockStatus === "onbackorder") return <span className="badge bg-amber-50 text-amber-800">Backorder</span>;
  return (
    <span className="badge gap-1 bg-green-50 text-green-800">
      <span className="h-1.5 w-1.5 rounded-full bg-green-600" aria-hidden="true" />
      {variant.stockQuantity !== null ? `${variant.stockQuantity.toLocaleString()} in stock` : "In stock"}
    </span>
  );
}

/**
 * One row of option buttons per attribute (Caliber, Color…). Picking an option keeps the
 * other choices when that combination exists, otherwise jumps to the closest one that does.
 * Products synced before attributes were stored fall back to one button per variant.
 */
function VariantPicker({ variants, selected, onSelect }: { variants: ProductVariant[]; selected: ProductVariant; onSelect: (v: ProductVariant) => void }) {
  const names = [...new Set(variants.flatMap((v) => v.attributes.map((a) => a.name)))];
  const tile = (active: boolean, available: boolean) =>
    `min-w-20 rounded-lg border-2 px-4 py-2 text-sm font-semibold transition duration-150 active:scale-95 ${
      active
        ? "border-accent bg-accent-soft/50 text-fg"
        : available
          ? "border-line bg-surface hover:border-muted"
          : "border-dashed border-line bg-surface font-normal text-muted line-through decoration-muted/50 hover:border-muted"
    }`;

  if (!names.length) {
    return (
      <fieldset>
        <legend className="mb-2 text-sm">
          <span className="font-semibold">Option:</span> <span className="text-muted">{selected.label}</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => (
            <button key={v.id} type="button" onClick={() => onSelect(v)} aria-pressed={v.id === selected.id} className={tile(v.id === selected.id, v.inStock)}>
              {v.label}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }

  const valueOf = (v: ProductVariant, name: string) => v.attributes.find((a) => a.name === name)?.option;
  return (
    <div className="space-y-4">
      {names.map((name) => {
        const options = [...new Set(variants.map((v) => valueOf(v, name)).filter((o): o is string => Boolean(o)))];
        const current = valueOf(selected, name);
        return (
          <fieldset key={name}>
            <legend className="mb-2 text-sm">
              <span className="font-semibold">{name}:</span> <span className="font-semibold text-muted">{current ?? "—"}</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {options.map((option) => {
                const withOption = variants.filter((v) => valueOf(v, name) === option);
                // Same choices for every other attribute, with this one swapped.
                const exact = withOption.find((v) => names.every((n) => n === name || valueOf(v, n) === valueOf(selected, n)));
                const target = exact ?? withOption.find((v) => v.inStock) ?? withOption[0]!;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => onSelect(target)}
                    aria-pressed={current === option}
                    title={exact && !exact.inStock ? "Out of stock" : undefined}
                    className={tile(current === option, (exact ?? target).inStock)}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

function AddToCart({ variant, qty, setQty, image, alertOn, onAlertChange }: { variant: ProductVariant; qty: number; setQty: (n: number) => void; image: string | null; alertOn: boolean; onAlertChange: (on: boolean) => void }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  const orderable = variant.inStock && !variant.restriction && variant.dealerPrice !== null;
  const min = variant.minQuantity;
  const max = variant.stockQuantity ?? undefined;
  const inCart = cart.lines.find((l) => l.id === variant.id)?.quantity ?? 0;
  const step = "flex h-11 w-11 items-center justify-center text-muted transition hover:bg-panel hover:text-fg active:scale-90 disabled:opacity-40";
  // Best Buy-style heart beside the main button; saves the option that's picked.
  const heart = <SaveButton item={variant} className="h-12 w-12 shrink-0" />;

  if (!orderable) {
    const outOfStock = !variant.inStock && !variant.restriction;
    return (
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <button type="button" disabled className={`btn w-full py-3 ${outOfStock ? "border border-red-200 bg-red-50 text-red-700 shadow-none disabled:opacity-100" : ""}`}>
            {variant.restriction ? "Not available for your account" : !variant.inStock ? "Out of stock" : "Not available to order"}
          </button>
          {/* Remount per variation, so switching variations shows that one's alert state. */}
          {outOfStock && <NotifyMe key={variant.id} variant={variant} on={alertOn} onChange={onAlertChange} />}
        </div>
        {heart}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold">Quantity</span>
        <div className="inline-flex items-center overflow-hidden rounded-md border border-line bg-surface">
          <button type="button" className={step} onClick={() => setQty(Math.max(min, qty - 1))} disabled={qty <= min} aria-label="Decrease quantity">
            <span className="icon-[lucide--minus] h-4 w-4" aria-hidden="true" />
          </button>
          <input
            type="number"
            min={min}
            max={max}
            value={qty}
            onChange={(e) => setQty(Math.max(min, Number(e.target.value) || min))}
            aria-label="Quantity"
            className="h-11 w-16 border-x border-line text-center tabular-nums outline-none [appearance:textfield] focus:bg-accent-soft/50 [&::-webkit-inner-spin-button]:appearance-none"
          />
          <button type="button" className={step} onClick={() => setQty(max ? Math.min(max, qty + 1) : qty + 1)} disabled={max !== undefined && qty >= max} aria-label="Increase quantity">
            <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={`btn-accent flex-1 rounded-full py-3 text-base ${added ? "from-green-500! to-green-700! shadow-green-600/30!" : ""}`}
          onClick={(e) => {
            cart.add(
              { id: variant.id, name: variant.name, sku: variant.sku, brandName: variant.brandName, store: variant.store, unitPrice: variant.dealerPrice!, minQuantity: variant.minQuantity, imageUrl: image },
              qty,
            );
            setAdded(true);
            setTimeout(() => setAdded(false), 1500);
            void flyToCart(e.currentTarget).then(cart.bump);
          }}
        >
          {added ? (
            <span key="added" className="inline-flex animate-pop-in items-center gap-2">
              <span className="icon-[lucide--check] h-5 w-5" aria-hidden="true" /> Added to cart
            </span>
          ) : (
            <span key="add" className="inline-flex items-center gap-2">
              <span className="icon-[lucide--shopping-cart] h-5 w-5" aria-hidden="true" /> Add to cart
            </span>
          )}
        </button>
        {heart}
      </div>
      {qty > 1 && <p className="text-center text-xs text-muted">{qty.toLocaleString()} × {usd(variant.dealerPrice!)} = <span className="font-semibold text-fg">{usd(variant.dealerPrice! * qty)}</span></p>}
      {inCart > 0 && (
        <p className="flex items-center justify-center gap-1.5 text-xs text-muted">
          <span className="icon-[lucide--shopping-bag] h-3.5 w-3.5 text-accent" aria-hidden="true" />
          {inCart.toLocaleString()} already in your cart ·{" "}
          <button type="button" onClick={cart.open} className="text-accent hover:underline">View cart</button>
        </p>
      )}
    </div>
  );
}

/**
 * "Notify me" pill on the top-right corner of the Out of stock button. Turns a back-in-stock
 * email alert on or off (src/lib/stock-alerts.ts); it's sent once, when a sync sees stock.
 */
function NotifyMe({ variant, on, onChange }: { variant: ProductVariant; on: boolean; onChange: (on: boolean) => void }) {
  const [pending, startTransition] = useTransition();
  const toggle = () =>
    startTransition(async () => {
      const next = !on;
      onChange(next); // optimistic
      try {
        const now = await toggleStockAlert({ store: variant.store, productId: variant.productId, variationId: variant.variationId }, next);
        onChange(now);
        if (now === next) showToast(now ? ON_MSG : OFF_MSG, { icon: now ? "icon-[lucide--bell-ring]" : "icon-[lucide--bell-off]" });
        else showToast("Couldn't change the alert. Please try again.", { ok: false });
      } catch {
        onChange(!next);
        showToast("Couldn't change the alert. Please try again.", { ok: false });
      }
    });
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={on}
      title={on ? "We'll email you when it's back in stock. Click to cancel." : "Email me when this is back in stock"}
      className={`absolute -right-2 -top-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow-md ring-2 transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-70 ${
        on ? "bg-white text-accent ring-accent" : "bg-accent text-white ring-white hover:bg-accent-dark"
      }`}
    >
      <span className={`${on ? "icon-[lucide--bell-ring]" : "icon-[lucide--bell]"} h-3.5 w-3.5`} aria-hidden="true" />
      {on ? "We'll notify you" : "Notify me"}
    </button>
  );
}
