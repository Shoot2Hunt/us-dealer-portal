import "server-only";
import { cache } from "react";
import { and, count, eq, gt, sql, type SQL } from "drizzle-orm";
import { accessRequests, db, emailLog, orders, storeOrders, syncState, users, type User } from "@/lib/db";
import { allBrands, can, type Capability } from "@/lib/auth/roles";
import { getStore, STORES } from "@/lib/woo/stores";
import { newProductCount } from "@/lib/product-listings";

/**
 * Numbers and areas for the admin home page and the admin sidebar, scoped to what this
 * admin can see (src/lib/auth/roles.ts). Cached per request: the layout and page share it.
 */

/** A store counts as needing a look if its last sync errored or nothing came in for this long. */
const STALE_MINUTES = 30;

export type AdminArea = { href: string; title: string; description: string; icon: string; cap: Capability; count?: number; countLabel?: string; alert?: boolean };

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

  const [pending, dealers, ordersWeek, needAttention, failedEmails, syncRows, newProducts, toApprove] = await Promise.all([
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

  return { everyBrand, brand, pending, dealers, ordersWeek, needAttention, failedEmails, storesNeedingLook, newProducts, toApprove };
}

export const getAdminDashboard = cache(async (admin: User) => {
  const data = await dashboardData(admin);
  const { pending, dealers, needAttention, failedEmails, storesNeedingLook, newProducts, toApprove } = data;
  const areas: AdminArea[] = [
    { href: "/admin/approvals", title: "Order approvals", description: "Approve new orders to charge the card and release them to the brands.", icon: "icon-[lucide--clipboard-check]", cap: "orders.approve", count: toApprove, countLabel: toApprove === 1 ? "order to approve" : "orders to approve", alert: toApprove > 0 },
    { href: "/admin/requests", title: "Access requests", description: "Verify FFL/SOT and approve or deny new dealers.", icon: "icon-[lucide--user-plus]", cap: "requests.manage", count: pending, countLabel: "pending", alert: pending > 0 },
    { href: "/admin/dealers", title: "Dealers & admins", description: "Dealer licences, brands, terms and status. Add and manage admins.", icon: "icon-[lucide--users]", cap: "dealers.view", count: dealers, countLabel: "active dealers" },
    { href: "/admin/orders", title: "Orders", description: "Search, filter and manage orders, payments and shipping.", icon: "icon-[lucide--receipt-text]", cap: "orders.view", count: needAttention, countLabel: "need attention", alert: needAttention > 0 },
    { href: "/admin/products", title: "Products", description: "Choose which products from the stores dealers see.", icon: "icon-[lucide--package-check]", cap: "catalog.manage", count: newProducts, countLabel: newProducts === 1 ? "new product to review" : "new products to review" },
    { href: "/admin/tiers", title: "Dealer tiers", description: "Spend levels and the % off retail each volume tier gets.", icon: "icon-[lucide--award]", cap: "tiers.manage" },
    { href: "/admin/payments", title: "Payments", description: "Authorize.net connection and payment setup.", icon: "icon-[lucide--credit-card]", cap: "payments.view" },
    { href: "/admin/sync", title: "Store sync", description: "Stock sync health for each brand store, and full syncs.", icon: "icon-[lucide--refresh-cw]", cap: "stores.sync", count: storesNeedingLook.length, countLabel: storesNeedingLook.length === 1 ? "store needs a look" : "stores need a look", alert: storesNeedingLook.length > 0 },
    { href: "/admin/emails", title: "Email log", description: "Every email the portal sent, with failures to retry.", icon: "icon-[lucide--mail]", cap: "emails.view", count: failedEmails, countLabel: "failed this week", alert: failedEmails > 0 },
  ];
  const myAreas = areas.filter((a) => can(admin, a.cap));
  return { ...data, areas: myAreas };
});
