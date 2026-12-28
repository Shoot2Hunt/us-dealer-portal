import "server-only";
import { cache } from "react";
import { and, count, eq, gt, sql, type SQL } from "drizzle-orm";
import { accessRequests, db, emailLog, orders, storeOrders, syncState, users, type User } from "@/lib/db";
import { allBrands, can } from "@/lib/auth/roles";
import { newMessageCount } from "@/lib/admin-data/server";
import { adminMenu } from "@/lib/admin-menu";
import { getStore, STORES } from "@/lib/woo/stores";
import { newProductCount } from "@/lib/product-listings";

/**
 * Numbers for the admin home page, and the admin menu with its badges, scoped to what this
 * admin can see (src/lib/auth/roles.ts). Cached per request: the layout and page share it.
 */

/** A store counts as needing a look if its last sync errored or nothing came in for this long. */
const STALE_MINUTES = 30;

/** Never break the dashboard over a number. */
const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;

/** The dashboard's numbers, scoped to what this admin can see. */
async function dashboardData(admin: User) {
  const everyBrand = allBrands(admin);
  const brand = admin.brandSlug ?? "__none__";
  // Brand admins only count orders that include their brand.
  const myOrders: SQL | undefined = everyBrand
    ? undefined
    : sql`exists (select 1 from ${storeOrders} where ${storeOrders.orderId} = ${orders.id} and ${storeOrders.store} = ${brand})`;
  const weekAgo = new Date(Date.now() - 7 * 864e5);

  const [pending, dealers, ordersWeek, needAttention, failedEmails, syncRows, newProducts, toApprove, newMessages] = await Promise.all([
    can(admin, "requests.manage")
      ? safe(db().select({ n: count() }).from(accessRequests).where(and(eq(accessRequests.status, "pending"), everyBrand ? undefined : eq(accessRequests.brandSlug, brand))).then(n), 0)
      : 0,
    safe(db().select({ n: count() }).from(users).where(and(eq(users.role, "dealer"), eq(users.status, "active"))).then(n), 0),
    safe(db().select({ n: count() }).from(orders).where(and(gt(orders.createdAt, weekAgo), myOrders)).then(n), 0),
    safe(db().select({ n: count() }).from(orders).where(and(eq(orders.status, "failed"), myOrders)).then(n), 0),
    can(admin, "emails.view")
      ? safe(db().select({ n: count() }).from(emailLog).where(and(eq(emailLog.status, "failed"), gt(emailLog.createdAt, weekAgo))).then(n), 0)
      : 0,
    can(admin, "stores.sync") ? safe(db().select().from(syncState), []) : [],
    can(admin, "catalog.manage") ? safe(newProductCount(admin), 0) : 0,
    can(admin, "orders.approve") ? safe(db().select({ n: count() }).from(orders).where(eq(orders.status, "pending_approval")).then(n), 0) : 0,
    can(admin, "content.edit") ? safe(newMessageCount(), 0) : 0,
  ]);

  const staleBefore = new Date(Date.now() - STALE_MINUTES * 60_000);
  const storesNeedingLook = can(admin, "stores.sync")
    ? STORES.filter((s) => {
        if (!getStore(s.key).url) return false; // not connected here
        const st = syncRows.find((r) => r.store === s.key);
        const last = [st?.lastSyncedAt, st?.lastWebhookAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0];
        return Boolean(st?.lastError) || !last || last < staleBefore;
      })
    : [];

  return { everyBrand, brand, pending, dealers, ordersWeek, needAttention, failedEmails, storesNeedingLook, newProducts, toApprove, newMessages };
}

export const getAdminDashboard = cache(async (admin: User) => {
  const data = await dashboardData(admin);
  return { ...data, menu: adminMenu(admin, { ...data, storesNeedingLook: data.storesNeedingLook.length }) };
});
