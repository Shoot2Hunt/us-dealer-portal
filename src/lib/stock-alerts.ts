import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, inventory, productListings, stockAlerts, users } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { backInStock } from "@/lib/email-templates";
import { reportError } from "@/lib/errors";
import { getCatalogSettings } from "@/lib/portal-data";
import { storeName, type StoreKey } from "@/lib/woo/stores";

/**
 * "Notify me" for out-of-stock items. A dealer turns an alert on from the product page; when a
 * sync or webhook sees the item orderable again, they get one email and the alert is done.
 */

export type AlertItem = { store: string; productId: number; variationId: number };

const itemWhere = (userId: string, i: AlertItem) =>
  and(eq(stockAlerts.userId, userId), eq(stockAlerts.store, i.store), eq(stockAlerts.productId, i.productId), eq(stockAlerts.variationId, i.variationId));

/** Variation ids (0 = simple product) of this product the user has a pending alert on. */
export async function pendingAlerts(userId: string, store: string, productId: number): Promise<number[]> {
  const rows = await db()
    .select({ variationId: stockAlerts.variationId })
    .from(stockAlerts)
    .where(and(eq(stockAlerts.userId, userId), eq(stockAlerts.store, store), eq(stockAlerts.productId, productId), isNull(stockAlerts.notifiedAt)));
  return rows.map((r) => r.variationId);
}

/** Every item the user is watching (a pending alert), as "store:productId:variationId" keys. */
export async function watchedKeys(userId: string): Promise<string[]> {
  const rows = await db()
    .select({ store: stockAlerts.store, productId: stockAlerts.productId, variationId: stockAlerts.variationId })
    .from(stockAlerts)
    .where(and(eq(stockAlerts.userId, userId), isNull(stockAlerts.notifiedAt)));
  return rows.map((r) => `${r.store}:${r.productId}:${r.variationId}`);
}

/** Turn an alert on or off. Turning it on again after an email re-arms it. */
export async function setAlert(userId: string, item: AlertItem, on: boolean) {
  if (!on) {
    await db().delete(stockAlerts).where(itemWhere(userId, item));
    return;
  }
  // Asking for an alert is asking for the email: switch product notifications back on if they were off.
  await db().update(users).set({ notifyProducts: true }).where(and(eq(users.id, userId), eq(users.notifyProducts, false)));
  await db()
    .insert(stockAlerts)
    .values({ userId, ...item })
    .onConflictDoUpdate({
      target: [stockAlerts.userId, stockAlerts.store, stockAlerts.productId, stockAlerts.variationId],
      set: { notifiedAt: null, createdAt: new Date() },
    });
}

/** Same rule as the catalog's `inStock` (src/lib/catalog.ts): orderable now. */
/** When backordered items are hidden (Admin → Settings → Catalog), only real stock counts. */
const ORDERABLE_IN_STOCK = sql`${inventory.stockStatus} = 'instock' and (not ${inventory.manageStock} or coalesce(${inventory.stockQuantity}, 0) > 0)`;
const ORDERABLE_INCL_BACKORDER = sql`${inventory.stockStatus} in ('instock', 'onbackorder') and (not ${inventory.manageStock} or ${inventory.stockStatus} = 'onbackorder' or coalesce(${inventory.stockQuantity}, 0) > 0)`;

/**
 * Email everyone waiting on an item in this store (or just this product) that is orderable again.
 * Alerts are claimed before sending, so two syncs running at once never send twice. Never
 * throws: a failed alert must not fail a sync or a checkout.
 */
export async function sendRestockAlerts(store: StoreKey, productId?: number): Promise<number> {
  try {
    const { hideBackorder } = await getCatalogSettings();
    const due = await db()
      .select({
        id: stockAlerts.id,
        userId: users.id,
        email: users.email,
        name: users.name,
        item: inventory.name,
        productId: stockAlerts.productId,
        variationId: stockAlerts.variationId,
      })
      .from(stockAlerts)
      .innerJoin(
        inventory,
        and(eq(inventory.store, stockAlerts.store), eq(inventory.productId, stockAlerts.productId), eq(inventory.variationId, stockAlerts.variationId)),
      )
      .innerJoin(users, eq(users.id, stockAlerts.userId))
      // Only products dealers can still see (Admin → Products); a hidden one waits until it's shown again.
      .innerJoin(
        productListings,
        and(eq(productListings.store, stockAlerts.store), eq(productListings.productId, stockAlerts.productId), eq(productListings.listed, true)),
      )
      .where(
        and(
          eq(stockAlerts.store, store),
          productId === undefined ? undefined : eq(stockAlerts.productId, productId),
          isNull(stockAlerts.notifiedAt),
          eq(users.status, "active"),
          // Account → Notifications → Product notifications.
          eq(users.notifyProducts, true),
          hideBackorder ? ORDERABLE_IN_STOCK : ORDERABLE_INCL_BACKORDER,
        ),
      );
    if (!due.length) return 0;

    const claimed = new Set(
      (
        await db()
          .update(stockAlerts)
          .set({ notifiedAt: new Date() })
          .where(and(inArray(stockAlerts.id, due.map((d) => d.id)), isNull(stockAlerts.notifiedAt)))
          .returning({ id: stockAlerts.id })
      ).map((r) => r.id),
    );

    // One email per person, listing everything of theirs that came back.
    const byUser = Map.groupBy(due.filter((d) => claimed.has(d.id)), (d) => d.userId);
    for (const rows of byUser.values()) {
      const { email, name } = rows[0]!;
      const items = rows.map((r) => ({
        name: r.item,
        brandName: storeName(store),
        url: appUrl(`/inventory/${store}/${r.productId}${r.variationId ? `?v=${r.variationId}` : ""}`),
      }));
      await sendEmail({ to: email, kind: "stock.back_in_stock", ...(await backInStock({ name, items })) });
    }
    return claimed.size;
  } catch (err) {
    reportError("restock alerts", err);
    return 0;
  }
}
