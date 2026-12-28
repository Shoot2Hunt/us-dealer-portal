import "server-only";
import { and, arrayContains, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, inventory, productListings, type User } from "@/lib/db";
import { allBrands } from "@/lib/auth/roles";
import { isStoreKey, STORES } from "@/lib/woo/stores";

/** Only this portal's stores; rows left from any other store's old sync are ignored. */
const portalStores = () => inArray(inventory.store, STORES.map((s) => s.key));

/**
 * Admin → Products: which synced WooCommerce products dealers see. Sync imports everything;
 * a product only shows on the portal once staff tick it (src/lib/catalog.ts). Decisions are
 * per product (all its variations), stored in product_listings so a re-sync never undoes
 * them. A product with no decision yet is "new" if a sync brought it in after picking started
 * (every row has inventory.createdAt), and has no status otherwise ("unreviewed").
 */

export const LISTING_VIEWS = ["all", "new", "listed", "hidden"] as const;
export type ListingView = (typeof LISTING_VIEWS)[number];
export type ListingStatus = Exclude<ListingView, "all"> | "unreviewed";

export const LISTING_LABEL: Record<ListingView, string> = {
  all: "All",
  new: "New",
  listed: "Shown to dealers",
  hidden: "Not for dealers"
};

const STOCK_FILTERS = ["in", "backorder", "out"] as const;

/**
 * `category` is a WooCommerce category slug. `stock`: "in" and "backorder" match a product with
 * at least one such variation (so a mixed one matches both); "out" needs them all sold out.
 */
export type ProductFilters = { view: ListingView; brand: string; category: string; q: string; stock: "" | (typeof STOCK_FILTERS)[number] };

/** Filters from a query string or form, scoped to this admin (brand admins: their brand only). */
export function parseProductFilters(admin: User, get: (k: string) => string | null | undefined, fallbackView: ListingView): ProductFilters {
  const s = (k: string) => (get(k) ?? "").trim();
  const view = (LISTING_VIEWS as readonly string[]).includes(s("view")) ? (s("view") as ListingView) : fallbackView;
  const brand = allBrands(admin) ? (isStoreKey(s("brand")) ? s("brand") : "") : (admin.brandSlug ?? "__none__");
  const stock = STOCK_FILTERS.find((k) => k === s("stock")) ?? "";
  return { view, brand, category: s("category").slice(0, 100), q: s("q").slice(0, 80), stock };
}

/** Undecided and every row (variation) first imported by a sync after picking started. */
const arrivedLater = sql`bool_and(${inventory.createdAt} is not null)`;

const statusSql = sql<ListingStatus>`case
  when ${productListings.listed} then 'listed'
  when not ${productListings.listed} then 'hidden'
  when ${arrivedLater} then 'new'
  else 'unreviewed' end`;

const anyInStock = sql<boolean>`bool_or(${inventory.stockStatus} not in ('outofstock', 'onbackorder'))`;
const anyOnBackorder = sql<boolean>`bool_or(${inventory.stockStatus} = 'onbackorder')`;

/** One row per product (variations grouped), with its listing status, before the view filter. */
function grouped(f: Omit<ProductFilters, "view">) {
  const having: SQL[] = [];
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    // Category slugs use dashes ("ammo-9mm"), so "ammo 9mm" should find them too.
    const slugLike = like.replace(/\s+/g, "-");
    having.push(
      sql`bool_or(${or(ilike(inventory.name, like), ilike(inventory.sku, like), ilike(inventory.parentName, like), ilike(sql`array_to_string(${inventory.categories}, ' ')`, slugLike))})`,
    );
  }
  if (f.stock === "in") having.push(anyInStock);
  if (f.stock === "backorder") having.push(anyOnBackorder);
  if (f.stock === "out") having.push(sql`bool_and(${inventory.stockStatus} = 'outofstock')`);

  return db()
    .select({
      store: inventory.store,
      productId: inventory.productId,
      name: sql<string>`coalesce(max(${inventory.parentName}), max(${inventory.name}))`.as("name"),
      imageUrl: sql<string | null>`max(${inventory.imageUrl})`.as("image_url"),
      permalink: sql<string | null>`min(${inventory.permalink})`.as("permalink"),
      skus: sql<string[]>`array_remove(array_agg(distinct ${inventory.sku}), null)`.as("skus"),
      // Variations carry their parent product's categories, so any row's list will do.
      categories: sql<string[]>`max(${inventory.categories})`.as("categories"),
      variants: sql<number>`count(*) filter (where ${inventory.variationId} <> 0)`.mapWith(Number).as("variants"),
      minPrice: sql<string | null>`min(${inventory.retailPrice})`.as("min_price"),
      maxPrice: sql<string | null>`max(${inventory.retailPrice})`.as("max_price"),
      inStock: anyInStock.as("in_stock"),
      onBackorder: anyOnBackorder.as("on_backorder"),
      quantity: sql<number | null>`sum(${inventory.stockQuantity}) filter (where ${inventory.manageStock})`.mapWith((v) => (v === null ? null : Number(v))).as("quantity"),
      status: statusSql.as("status"),
    })
    .from(inventory)
    .leftJoin(productListings, and(eq(productListings.store, inventory.store), eq(productListings.productId, inventory.productId)))
    .where(and(portalStores(), f.brand ? eq(inventory.store, f.brand) : undefined, f.category ? arrayContains(inventory.categories, [f.category]) : undefined))
    .groupBy(inventory.store, inventory.productId, productListings.listed)
    .having(having.length ? and(...having) : undefined);
}

export type ListingRow = {
  store: string;
  productId: number;
  name: string;
  imageUrl: string | null;
  permalink: string | null;
  skus: string[];
  categories: string[];
  variants: number;
  minPrice: number | null;
  maxPrice: number | null;
  /** At least one variation in stock now (not counting backorder). */
  inStock: boolean;
  /** At least one variation on backorder. */
  onBackorder: boolean;
  quantity: number | null;
  status: ListingStatus;
};

/** Every category slug among the products of one brand ("" = all of this portal's brands), A–Z. */
export async function listCategories(brand: string): Promise<string[]> {
  const rows = await db()
    .selectDistinct({ c: sql<string>`unnest(${inventory.categories})`.as("c") })
    .from(inventory)
    .where(and(portalStores(), brand ? eq(inventory.store, brand) : undefined))
    .orderBy(sql`1`);
  return rows.map((r) => r.c).filter(Boolean);
}

/** One page of products for the admin table, plus how many products are in each view. */
export async function listProducts(f: ProductFilters, page: number, size: number) {
  const sub = grouped(f).as("p");
  const where = f.view === "all" ? undefined : eq(sub.status, f.view);
  const [rows, counts] = await Promise.all([
    db()
      .select()
      .from(sub)
      .where(where)
      // New ones newest first (WooCommerce ids only go up), so fresh arrivals are on top.
      .orderBy(...(f.view === "new" ? [desc(sub.productId)] : [asc(sub.name), asc(sub.productId)]))
      .limit(size)
      .offset((page - 1) * size),
    db().select({ status: sub.status, n: count() }).from(sub).groupBy(sub.status),
  ]);
  const countOf = (s: ListingStatus) => counts.find((c) => c.status === s)?.n ?? 0;
  const viewCounts: Record<ListingView, number> = {
    new: countOf("new"),
    listed: countOf("listed"),
    hidden: countOf("hidden"),
    // "all" includes undecided products from before picking started, which have no tab.
    all: counts.reduce((n, c) => n + c.n, 0),
  };
  return {
    rows: rows.map((r): ListingRow => ({
      store: r.store,
      productId: r.productId,
      name: r.name,
      imageUrl: r.imageUrl,
      permalink: r.permalink && /^https?:\/\//i.test(r.permalink) ? r.permalink.split("?")[0]! : null,
      skus: r.skus ?? [],
      categories: r.categories ?? [],
      variants: r.variants,
      minPrice: r.minPrice === null ? null : Number(r.minPrice),
      maxPrice: r.maxPrice === null ? null : Number(r.maxPrice),
      inStock: r.inStock,
      onBackorder: r.onBackorder,
      quantity: r.quantity,
      status: r.status,
    })),
    counts: viewCounts,
    total: viewCounts[f.view],
  };
}

/** Every product matching the filters (for "select all N matching"). */
export async function productsMatching(f: ProductFilters): Promise<{ store: string; productId: number }[]> {
  const sub = grouped(f).as("p");
  return db()
    .select({ store: sub.store, productId: sub.productId })
    .from(sub)
    .where(f.view === "all" ? undefined : eq(sub.status, f.view));
}

/** Show (listed = true) or hide products for dealers. Returns how many were saved. */
export async function setListings(admin: User, items: { store: string; productId: number }[], listed: boolean): Promise<number> {
  const mine = items.filter((i) => isStoreKey(i.store) && (allBrands(admin) || i.store === admin.brandSlug));
  const now = new Date();
  for (let i = 0; i < mine.length; i += 500) {
    await db()
      .insert(productListings)
      .values(mine.slice(i, i + 500).map((p) => ({ store: p.store, productId: p.productId, listed, decidedBy: admin.id, decidedAt: now })))
      .onConflictDoUpdate({
        target: [productListings.store, productListings.productId],
        set: { listed, decidedBy: admin.id, decidedAt: now },
      });
  }
  return mine.length;
}

/** Products a sync brought in since picking started that nobody has decided on yet. */
export async function newProductCount(admin: User): Promise<number> {
  const brand = allBrands(admin) ? undefined : eq(inventory.store, admin.brandSlug ?? "__none__");
  const sub = db()
    .select({ store: inventory.store })
    .from(inventory)
    .leftJoin(productListings, and(eq(productListings.store, inventory.store), eq(productListings.productId, inventory.productId)))
    .where(and(isNull(productListings.listed), portalStores(), brand))
    .groupBy(inventory.store, inventory.productId)
    .having(arrivedLater)
    .as("n");
  const [r] = await db().select({ n: count() }).from(sub);
  return r?.n ?? 0;
}
