import "server-only";
import { and, countDistinct, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { contactMessages, db, orderLines, orders, storeOrders, users, type User } from "@/lib/db";
import { allBrands, can } from "@/lib/auth/roles";
import { reportError } from "@/lib/errors";
import { COUNTED } from "@/lib/stats";

/** The lists on the admin dashboard. Brand admins only get orders and sales of their own brand. */

const ROWS = 6;

/** One list failing shouldn't take the others down: null shows "couldn't load". */
const orNull = <T,>(scope: string, p: Promise<T>): Promise<T | null> =>
  p.catch((err) => {
    reportError(`dashboard: ${scope}`, err);
    return null;
  });

export async function getDashboardActivity(admin: User, days: number) {
  const d = db();
  const brand = allBrands(admin) ? null : (admin.brandSlug ?? "__none__");
  const counted = and(gte(orders.createdAt, new Date(Date.now() - days * 864e5)), inArray(orders.status, [...COUNTED]));

  const recentOrders = async () => {
    const rows = await d
      .select({ id: orders.id, number: orders.number, status: orders.status, total: orders.total, createdAt: orders.createdAt, company: users.company, name: users.name })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(brand === null ? undefined : sql`exists (select 1 from ${storeOrders} where ${storeOrders.orderId} = ${orders.id} and ${storeOrders.store} = ${brand})`)
      .orderBy(desc(orders.createdAt))
      .limit(ROWS);
    const parts = rows.length ? await d.select({ orderId: storeOrders.orderId, woo: storeOrders.wooStatus }).from(storeOrders).where(inArray(storeOrders.orderId, rows.map((r) => r.id))) : [];
    return rows.map((r) => ({ ...r, total: Number(r.total), dealer: r.company || r.name, woo: parts.filter((p) => p.orderId === r.id).map((p) => p.woo) }));
  };

  const topProducts = async () => {
    const revenue = sql<string>`sum(${orderLines.unitPrice} * ${orderLines.quantity} - ${orderLines.discount})`;
    const rows = await d
      .select({ store: orderLines.store, productId: orderLines.productId, variationId: orderLines.variationId, name: sql<string>`max(${orderLines.name})`, units: sql<number>`sum(${orderLines.quantity})::int`, revenue })
      .from(orderLines)
      .innerJoin(orders, eq(orders.id, orderLines.orderId))
      .where(and(counted, brand === null ? undefined : eq(orderLines.store, brand)))
      .groupBy(orderLines.store, orderLines.productId, orderLines.variationId)
      .orderBy(desc(revenue))
      .limit(ROWS);
    return rows.map((r) => ({ key: `${r.store}/${r.productId}/${r.variationId}`, name: r.name, units: r.units, revenue: Number(r.revenue) }));
  };

  const topDealers = async () => {
    // Same sums as the Sales number: whole orders, or just this brand's part of them.
    const revenue = brand === null ? sql<string>`sum(${orders.total})` : sql<string>`sum(${storeOrders.subtotal})`;
    const base = d.select({ id: users.id, company: users.company, name: users.name, email: users.email, orders: countDistinct(orders.id), revenue }).from(orders).innerJoin(users, eq(users.id, orders.userId)).$dynamic();
    const rows = await (brand === null ? base : base.innerJoin(storeOrders, and(eq(storeOrders.orderId, orders.id), eq(storeOrders.store, brand))))
      .where(counted)
      .groupBy(users.id)
      .orderBy(desc(revenue))
      .limit(ROWS);
    return rows.map((r) => ({ id: r.id, dealer: r.company || r.name, email: r.email, orders: r.orders, revenue: Number(r.revenue) }));
  };

  const recentMessages = () =>
    d
      .select({ id: contactMessages.id, number: contactMessages.number, name: contactMessages.name, company: contactMessages.company, message: contactMessages.message, status: contactMessages.status, submittedAt: contactMessages.submittedAt })
      .from(contactMessages)
      .orderBy(desc(contactMessages.submittedAt))
      .limit(5);

  const [orderRows, products, dealers, messages] = await Promise.all([
    orNull("orders", recentOrders()),
    orNull("products", topProducts()),
    orNull("dealers", topDealers()),
    // Not shown at all (undefined) to someone who can't open Messages.
    can(admin, "content.edit") ? orNull("messages", recentMessages()) : undefined,
  ]);
  return { orders: orderRows, products, dealers, messages };
}
