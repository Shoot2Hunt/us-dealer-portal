import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/lib/auth/session";
import { getProduct } from "@/lib/catalog";
import { refreshProduct } from "@/lib/woo/sync";
import { configuredStores, isStoreKey } from "@/lib/woo/stores";
import { descriptionExcerpt, sanitizeProductHtml } from "@/lib/sanitize";
import { categoryLabel } from "../../filters";
import { ProductView } from "./product-view";
import { pendingAlerts } from "@/lib/stock-alerts";
import { DEFAULT_LIST, getSavedState } from "@/lib/saved-items";
import { SavedListsProvider } from "@/components/saved-lists";
import { purchaseHistory, similarItems } from "@/lib/product-extras";
import { Expandable, SimilarItems } from "./product-sections";
import type { ProductSpec } from "@/lib/db";

/** Don't re-fetch the same product from its store more often than this. */
const REFRESH_COOLDOWN_MS = 10 * 60_000;

/**
 * One lookup per request, shared by the metadata and the page. Products synced before the
 * detail fields existed have no description or photos: fetch that one product fresh from
 * its WooCommerce store first (bounded wait), so its page is complete without a full sync.
 */
const load = cache(async (store: string, id: string) => {
  const productId = Number(id);
  if (!Number.isSafeInteger(productId) || productId <= 0) return null;
  const user = await requireUser();
  const product = await getProduct(user, store, productId);
  const missingDetails = product && !product.description && !product.shortDescription && product.images.length === 0;
  if (!missingDetails || !isStoreKey(store) || Date.now() - product.syncedAt.getTime() < REFRESH_COOLDOWN_MS) return product;
  // No store credentials here (e.g. local development without WOO_* env vars): show what we have.
  if (!configuredStores().some((s) => s.key === store)) return product;
  try {
    await Promise.race([refreshProduct(store, productId), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 8000))]);
    return (await getProduct(user, store, productId)) ?? product;
  } catch (err) {
    console.error("[product page] refresh failed", store, productId, err);
    return product;
  }
});

export async function generateMetadata({ params }: PageProps<"/inventory/[store]/[id]">): Promise<Metadata> {
  const { store, id } = await params;
  const product = await load(store, id);
  return { title: product ? `${product.name} · ${product.brandName}` : "Product not found" };
}

export default async function ProductPage({ params, searchParams }: PageProps<"/inventory/[store]/[id]">) {
  const [{ store, id }, sp] = await Promise.all([params, searchParams]);
  const product = await load(store, id);
  if (!product) notFound();
  // Variations this dealer asked to hear about when they're back in stock.
  const user = await requireUser();
  const userId = user.id;
  const [alerts, saved, history, similar] = await Promise.all([
    pendingAlerts(userId, product.store, product.productId).catch(() => []),
    getSavedState(userId).catch(() => ({ lists: [DEFAULT_LIST], saved: {} })),
    purchaseHistory(userId, product.store, product.productId).catch(() => null),
    similarItems(user, product).catch((err) => (console.error("[product page] similar items", err), [])),
  ]);

  const v = Number(Array.isArray(sp.v) ? sp.v[0] : sp.v);
  const initial = product.variants.find((x) => x.variationId === v) ?? product.variants.find((x) => x.inStock) ?? product.variants[0]!;
  const description = sanitizeProductHtml(product.description);
  const { description: _raw, shortDescription, ...rest } = product;
  void _raw; // raw HTML stays on the server
  const hasSpecs = product.specs.length > 0;

  return (
    <SavedListsProvider initial={saved}>
    {/* data-wide-page: PortalChrome widens <main> to line up with the header and footer. */}
    <div data-wide-page className="space-y-10">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
        <Link href="/inventory" transitionTypes={["nav-back"]} className="font-nav text-accent underline-offset-2 hover:underline">
          Inventory
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={`/inventory?brand=${encodeURIComponent(product.store)}`} transitionTypes={["nav-back"]} className="font-nav text-accent underline-offset-2 hover:underline">
          {product.brandName}
        </Link>
        <span aria-hidden="true">/</span>
        {product.categories[0] && (
          <>
            <Link href={`/inventory?cat=${encodeURIComponent(product.categories[0])}`} transitionTypes={["nav-back"]} className="font-nav text-accent underline-offset-2 hover:underline">
              {categoryLabel(product.categories[0])}
            </Link>
            <span aria-hidden="true">/</span>
          </>
        )}
        <span aria-current="page">{product.name}</span>
      </nav>

      <ProductView
        product={{ ...rest, shortDescriptionHtml: sanitizeProductHtml(shortDescription), hasDescription: Boolean(description), descriptionExcerpt: descriptionExcerpt(description) }}
        initialVariantId={initial.id}
        alertVariationIds={alerts}
        history={history}
      />

      {product.specs.length >= 2 && (
        <section aria-labelledby="highlights-title" className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 id="highlights-title" className="mb-4 text-2xl font-bold">Highlights</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {product.specs.slice(0, 8).map((s) => (
              <li key={s.name}>
                <a href="#specs" className="group flex items-center gap-3 rounded-lg bg-panel px-4 py-3 transition hover:bg-accent-soft/60">
                  <span className={`${specIcon(s)} h-6 w-6 shrink-0 text-fg`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-muted">{s.name}</span>
                    <span className="block truncate font-semibold">{s.value}</span>
                  </span>
                  <span className="icon-[lucide--chevron-right] h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Prominent on purpose: dealers were scrolling past a plain card. */}
      <section aria-labelledby="about-title" className="overflow-hidden rounded-2xl border border-line bg-surface shadow-md shadow-ink/5">
        <div className="flex items-center gap-2.5 border-b-2 border-accent bg-linear-to-r from-ink via-ink-soft to-header-end px-6 py-4 text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent">
            <span className="icon-[lucide--file-text] h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <h2 id="about-title" className="font-display text-xl font-bold tracking-tight">About this item</h2>
        </div>
        <div className={`grid gap-10 px-6 py-6 ${hasSpecs ? "lg:grid-cols-2" : ""}`}>
          <div id="description" className="min-w-0 scroll-mt-24">
            <h3 className="mb-3 text-xl font-bold">Features</h3>
            {description ? (
              <Expandable label="See all features">
                <div className="prose-content text-[15px] leading-relaxed" dangerouslySetInnerHTML={{ __html: description }} />
              </Expandable>
            ) : (
              <p className="text-sm text-muted">
                {product.brandName} hasn&apos;t added a description for this product yet.
                {product.productUrl && (
                  <>
                    {" "}
                    <a href={product.productUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                      See it on their website
                    </a>
                    .
                  </>
                )}
              </p>
            )}
          </div>
          {hasSpecs && (
            <div id="specs" className="min-w-0 scroll-mt-24">
              <h3 className="mb-3 text-xl font-bold">Specifications</h3>
              <Expandable label={`See all ${product.specs.length} specifications`}>
                <dl className="text-sm">
                  {product.specs.map((s) => (
                    <div key={s.name} className="grid grid-cols-2 gap-4 rounded-md px-4 py-2.5 odd:bg-panel">
                      <dt className="font-semibold">{s.name}</dt>
                      <dd>{s.value}</dd>
                    </div>
                  ))}
                </dl>
              </Expandable>
            </div>
          )}
        </div>
        {product.categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4 text-sm">
            <span className="text-muted">Categories:</span>
            {product.categories.map((c) => (
              <Link
                key={c}
                href={`/inventory?cat=${encodeURIComponent(c)}`}
                transitionTypes={["nav-back"]}
                className="badge bg-panel text-fg transition-colors hover:bg-accent-soft hover:text-accent-dark"
              >
                {categoryLabel(c)}
              </Link>
            ))}
          </div>
        )}
      </section>

      {similar.length > 0 && <SimilarItems items={similar} subtitle="Based on what dealers bought" />}
    </div>
    </SavedListsProvider>
  );
}

/** A Highlights icon from the spec's name, e.g. "Caliber" → crosshair. */
function specIcon(s: ProductSpec): string {
  const n = s.name.toLowerCase();
  if (/calib|bore|cartridge/.test(n)) return "icon-[lucide--crosshair]";
  if (/weight/.test(n)) return "icon-[lucide--weight]";
  if (/length|diameter|width|height|size|dimension/.test(n)) return "icon-[lucide--ruler]";
  if (/thread|mount|attach/.test(n)) return "icon-[lucide--cog]";
  if (/material|construct/.test(n)) return "icon-[lucide--layers]";
  if (/finish|color|colour|coating/.test(n)) return "icon-[lucide--paintbrush]";
  if (/sound|db|decibel|suppress/.test(n)) return "icon-[lucide--volume-x]";
  if (/warrant/.test(n)) return "icon-[lucide--shield-check]";
  if (/rated|rating|power|magnum/.test(n)) return "icon-[lucide--gauge]";
  if (/model|series/.test(n)) return "icon-[lucide--tag]";
  return "icon-[lucide--list-checks]";
}
