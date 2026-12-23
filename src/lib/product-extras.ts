import "server-only";
import { and, countDistinct, desc, eq, inArray, max, ne, notInArray, or, sum } from "drizzle-orm";
import { db, orderLines, orders, type User } from "@/lib/db";
import { getCatalog, type CatalogItem } from "@/lib/catalog";

/**
 * Extras for the product page (/inventory/[store]/[id]): the dealer's own history with the
 * product, and similar items, picked from what dealers bought together, then by category.
 */

const COUNTED = notInArray(orders.status, ["cancelled", "failed"]);

export type PurchaseHistory = { orders: number; units: number; lastOrdered: string };

/** How often this dealer has ordered the product (any option), or null if never. */
export async function purchaseHistory(userId: string, store: string, productId: number): Promise<PurchaseHistory | null> {
  const [row] = await db()
    .select({ orders: countDistinct(orderLines.orderId), units: sum(orderLines.quantity).mapWith(Number), last: max(orders.createdAt) })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(and(eq(orders.userId, userId), eq(orderLines.store, store), eq(orderLines.productId, productId), COUNTED));
  if (!row?.orders || !row.last) return null;
  return { orders: row.orders, units: row.units ?? 0, lastOrdered: row.last.toISOString() };
}

/** One card per product: its first in-stock option, else its first. */
function oneEach(items: CatalogItem[]): Map<string, CatalogItem> {
  const m = new Map<string, CatalogItem>();
  for (const i of items) {
    const k = `${i.store}:${i.productId}`;
    const cur = m.get(k);
    if (!cur || (!cur.inStock && i.inStock)) m.set(k, i);
  }
  return m;
}

/**
 * Up to `limit` other products: first those most often on the same orders as this one
 * (by any dealer), then ones sharing the most categories, in stock first.
 */
export async function similarItems(user: User, product: { store: string; productId: number; categories: string[] }, limit = 10): Promise<CatalogItem[]> {
  const sameOrders = db()
    .select({ id: orderLines.orderId })
    .from(orderLines)
    .where(and(eq(orderLines.store, product.store), eq(orderLines.productId, product.productId)));
  const [together, catalog] = await Promise.all([
    db()
      .select({ store: orderLines.store, productId: orderLines.productId, n: countDistinct(orderLines.orderId) })
      .from(orderLines)
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .where(and(inArray(orderLines.orderId, sameOrders), or(ne(orderLines.store, product.store), ne(orderLines.productId, product.productId)), COUNTED))
      .groupBy(orderLines.store, orderLines.productId)
      .orderBy(desc(countDistinct(orderLines.orderId)))
      .limit(limit)
      .catch(() => []),
    getCatalog(user),
  ]);

  const byProduct = oneEach(catalog);
  byProduct.delete(`${product.store}:${product.productId}`);
  const picked: CatalogItem[] = [];
  for (const t of together) {
    const item = byProduct.get(`${t.store}:${t.productId}`);
    if (item && picked.length < limit) {
      picked.push(item);
      byProduct.delete(`${t.store}:${t.productId}`);
    }
  }
  if (picked.length < limit && product.categories.length) {
    const cats = new Set(product.categories);
    const shared = (i: CatalogItem) => i.categories.filter((c) => cats.has(c)).length;
    const rest = [...byProduct.values()]
      .map((i) => ({ i, s: shared(i) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || Number(b.i.inStock) - Number(a.i.inStock) || Number(a.i.store !== product.store) - Number(b.i.store !== product.store));
    for (const { i } of rest) {
      if (picked.length >= limit) break;
      picked.push(i);
    }
  }
  return picked;
}
