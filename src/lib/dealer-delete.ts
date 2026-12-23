import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, licenseDocuments, orderLines, orders, payments, savedItems, savedLists, stockAlerts, storeCustomers, storeOrders, users } from "@/lib/db";

/** Orders that never went anywhere: deleted along with the dealer. */
const DEAD_ORDER = new Set<string>(["cancelled", "failed"]);
/** Payment states where money really moved: such an order's records are kept, so the dealer is too. */
const MONEY_MOVED = new Set<string>(["captured", "settled", "received"]);

/**
 * Why each of these dealers can't be deleted (dealers missing from the map can be).
 * Blocked: any order that is live or paid, or a cancelled one where money was actually taken.
 */
export async function dealerDeleteBlockers(userIds: string[]): Promise<Map<string, string>> {
  const blocked = new Map<string, string>();
  if (!userIds.length) return blocked;
  const rows = await db()
    .select({ userId: orders.userId, status: orders.status, paymentStatus: payments.status })
    .from(orders)
    .leftJoin(payments, eq(payments.orderId, orders.id))
    .where(inArray(orders.userId, userIds));
  for (const r of rows) {
    if (blocked.has(r.userId)) continue;
    if (!DEAD_ORDER.has(r.status)) blocked.set(r.userId, "Has open or paid orders, so it can't be deleted. Suspend it instead.");
    else if (r.paymentStatus && MONEY_MOVED.has(r.paymentStatus)) blocked.set(r.userId, "Has a cancelled order that was paid, so its records are kept. Suspend it instead.");
  }
  return blocked;
}

/**
 * Delete a dealer, their cancelled/failed orders (lines, store orders, payments), store logins
 * and stock alerts, in one batch. Licence copies from an access request stay with that request.
 * The caller checks dealerDeleteBlockers first. Returns how many orders went with them.
 */
export async function deleteDealerAccount(id: string): Promise<number> {
  const dead = await db().select({ id: orders.id }).from(orders).where(eq(orders.userId, id));
  const orderIds = dead.map((o) => o.id);
  const byOrder = orderIds.length
    ? [
        db().delete(payments).where(inArray(payments.orderId, orderIds)),
        db().delete(storeOrders).where(inArray(storeOrders.orderId, orderIds)),
        db().delete(orderLines).where(inArray(orderLines.orderId, orderIds)),
        db().delete(orders).where(inArray(orders.id, orderIds)),
      ]
    : [];
  await db().batch([
    db().delete(storeCustomers).where(eq(storeCustomers.userId, id)),
    ...byOrder,
    db().delete(stockAlerts).where(eq(stockAlerts.userId, id)),
    db().delete(savedItems).where(eq(savedItems.userId, id)),
    db().delete(savedLists).where(eq(savedLists.userId, id)),
    db().delete(licenseDocuments).where(and(eq(licenseDocuments.userId, id), isNull(licenseDocuments.accessRequestId))),
    db().update(licenseDocuments).set({ userId: null }).where(eq(licenseDocuments.userId, id)),
    db().delete(users).where(and(eq(users.id, id), eq(users.role, "dealer"))),
  ]);
  return orderIds.length;
}
