import Link from "next/link";
import { MULTI_BRAND } from "@/lib/brands";
import { requireCapability } from "@/lib/auth/session";
import { allBrands } from "@/lib/auth/roles";
import { getBrands } from "@/sanity/content";
import { storeName, STORES } from "@/lib/woo/stores";
import { LISTING_LABEL, LISTING_VIEWS, listCategories, listProducts, parseProductFilters } from "@/lib/product-listings";
import { categoryLabel } from "../../inventory/filters";
import { ProductsTable, type ProductRow } from "./products-table";

export const metadata = { title: "Products" };

const PAGE_SIZE = 100;

/**
 * Choose which synced WooCommerce products dealers see. Everything keeps syncing; only
 * ticked products show on the portal, and a hidden one stays hidden after every sync.
 */
export default async function AdminProductsPage({ searchParams }: PageProps<"/admin/products">) {
  const [admin, sp] = await Promise.all([requireCapability("catalog.manage"), searchParams]);
  const get = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const everyBrand = allBrands(admin);
  const f = parseProductFilters(admin, get, "all");
  const page = Math.max(1, Number(get("page")) || 1);

  const [{ rows, counts, total }, brands, categories] = await Promise.all([listProducts(f, page, PAGE_SIZE), getBrands(), listCategories(f.brand)]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const brandName = (key: string) => brands.find((b) => b.storeKey === key)?.name ?? storeName(key);
  // Only brands this admin manages.
  const inactive = brands.filter((b) => !b.active && (everyBrand || b.storeKey === admin.brandSlug));

  const data: ProductRow[] = rows.map((r) => ({ ...r, brandName: brandName(r.store) }));
  /** The filters as sent to the bulk action ("select all N matching"). */
  const filters = { view: f.view, q: f.q, stock: f.stock, brand: everyBrand ? f.brand : "", category: f.category };

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filters, ...patch })) if (v) p.set(k, v);
    return `/admin/products?${p}`;
  };
  const filtered = Boolean(f.q || f.stock || f.category || (everyBrand && f.brand));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Products</h1>
        <p className="max-w-3xl text-sm text-muted">
          Dealers only see the products ticked here. Every product keeps syncing from the stores in the background, so stock and prices are
          ready the moment you show one. Products you mark <em>not for dealers</em> stay hidden after every sync.
        </p>
      </div>

      {/* An inactive brand (Products → Brands) hides all its products from dealers, ticked or not. */}
      {inactive.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <span className="icon-[lucide--eye-off] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>{inactive.map((b) => b.name).join(", ")}</strong> {inactive.length === 1 ? "is" : "are"} switched off in <Link href="/admin/brands" className="font-medium underline">Brands</Link>, so dealers
            don&apos;t see any of {inactive.length === 1 ? "its" : "their"} products, even ones shown here. Turn the brand&apos;s <em>Show in portal</em> switch
            back on there to show them.
          </span>
        </p>
      )}

      {counts.new > 0 && f.view !== "new" && (
        <p className="flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
          <span className="icon-[lucide--sparkles] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {counts.new.toLocaleString()} new product{counts.new === 1 ? "" : "s"} from the stores {counts.new === 1 ? "hasn't" : "haven't"} been reviewed.{" "}
            <Link href={href({ view: "new", page: "" })} className="font-medium underline">Review them</Link>
          </span>
        </p>
      )}

      {/* Search + filters: a plain GET form, so every view has its own link. */}
      <form action="/admin/products" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="view" value={f.view} />
        <div className="min-w-[14rem] flex-1">
          <label className="label" htmlFor="q">Search</label>
          <div className="relative">
            <span className="icon-[lucide--search] pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input id="q" name="q" defaultValue={f.q} className="input pl-9" placeholder="Product name, SKU or category" />
          </div>
        </div>
        {everyBrand && MULTI_BRAND && (
          <div>
            <label className="label" htmlFor="brand">Brand</label>
            <select id="brand" name="brand" defaultValue={f.brand} className="input">
              <option value="">All brands</option>
              {STORES.map((s) => <option key={s.key} value={s.key}>{brandName(s.key)}</option>)}
            </select>
          </div>
        )}
        {(categories.length > 0 || f.category) && (
          <div>
            <label className="label" htmlFor="category">Category</label>
            <select id="category" name="category" defaultValue={f.category} className="input">
              <option value="">All categories</option>
              {/* A category from an old link that no product has any more stays selectable. */}
              {(categories.includes(f.category) || !f.category ? categories : [f.category, ...categories]).map((c) => (
                <option key={c} value={c}>{categoryLabel(c)}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="stock">Stock</label>
          <select id="stock" name="stock" defaultValue={f.stock} className="input">
            <option value="">Any</option>
            <option value="in">In stock</option>
            <option value="backorder">On backorder</option>
            <option value="out">Out of stock</option>
          </select>
        </div>
        <button className="btn">Search</button>
        {filtered && <Link href={href({ q: "", stock: "", brand: "", category: "" })} className="btn-ghost">Clear</Link>}
      </form>

      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filter by dealer status">
        {LISTING_VIEWS.map((v) => (
          <Link key={v} href={href({ view: v, page: "" })} className={`rounded-full border px-3 py-1 ${f.view === v ? "border-ink bg-ink text-white dark:border-fg dark:bg-fg dark:text-page" : "border-line hover:bg-panel"}`}>
            {LISTING_LABEL[v]} <span className="opacity-70">{counts[v].toLocaleString()}</span>
          </Link>
        ))}
      </nav>

      <ProductsTable rows={data} total={total} filters={filters} />

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">Page {page} of {pages}</span>
          <div className="flex gap-2">
            {page > 1 && <Link className="btn-ghost" href={href({ page: String(page - 1) })}>← Previous</Link>}
            {page < pages && <Link className="btn-ghost" href={href({ page: String(page + 1) })}>Next →</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
