import "server-only";
import { and, countDistinct, desc, eq, max, notInArray, or, sum } from "drizzle-orm";
import { db, inventory, orderLines, orders, type User } from "@/lib/db";
import { loadCatalogContext, toCatalogItem, type CatalogItem } from "@/lib/catalog";

/**
 * Account → Frequently purchased: what the dealer orders most, from their order history, with
 * today's price and stock so they can reorder in a click. Cancelled and failed orders don't count.
 */

export type FrequentItem = {
  store: string;
  productId: number;
  variationId: number;
  /** As it was named on their last order, for items no longer in the catalog. */
  name: string;
  /** How many orders it was on, and how many units in all. */
  orders: number;
  units: number;
  lastOrdered: Date;
  /** Units per order, rounded: what "Add your usual" puts in the cart. */
  usual: number;
  /** Today's catalog entry (price, stock), or null if it's no longer offered. */
  item: CatalogItem | null;
};

export async function getFrequentItems(user: User, limit = 48): Promise<FrequentItem[]> {
  const rows = await db()
    .select({
      store: orderLines.store,
      productId: orderLines.productId,
      variationId: orderLines.variationId,
      name: max(orderLines.name),
      orders: countDistinct(orderLines.orderId),
      units: sum(orderLines.quantity).mapWith(Number),
      lastOrdered: max(orders.createdAt),
    })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .where(and(eq(orders.userId, user.id), notInArray(orders.status, ["cancelled", "failed"])))
    .groupBy(orderLines.store, orderLines.productId, orderLines.variationId)
    .orderBy(desc(countDistinct(orderLines.orderId)), desc(sum(orderLines.quantity)), desc(max(orders.createdAt)))
    .limit(limit);
  if (!rows.length) return [];

  const [stock, ctx] = await Promise.all([
    db()
      .select()
      .from(inventory)
      .where(or(...rows.map((r) => and(eq(inventory.store, r.store), eq(inventory.productId, r.productId), eq(inventory.variationId, r.variationId))))),
    loadCatalogContext(user),
  ]);

  return rows.map((r) => {
    const inv = stock.find((s) => s.store === r.store && s.productId === r.productId && s.variationId === r.variationId);
    const item = inv ? toCatalogItem(inv, user, ctx) : null;
    const usual = Math.max(item?.minQuantity ?? 1, Math.round((r.units ?? 0) / Math.max(1, r.orders)));
    return {
      store: r.store,
      productId: r.productId,
      variationId: r.variationId,
      name: item?.name ?? r.name ?? "Item",
      orders: r.orders,
      units: r.units ?? 0,
      lastOrdered: r.lastOrdered ?? new Date(0),
      usual,
      item,
    };
  });
}
