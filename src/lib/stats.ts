import "server-only";
import { and, count, countDistinct, desc, eq, gte, inArray, isNotNull, lt, sql, sum } from "drizzle-orm";
import { accessRequests, db, orders, pageViews, storeOrders, type User } from "@/lib/db";
import { allBrands, isAdminRole } from "@/lib/auth/roles";
import { STATS_RANGES, type Stats, type StatsRange } from "./stats-shared";

/** Traffic and sales for Admin → Analytics and Studio → Statistics. */

/** Orders that count toward revenue: paid, or waiting on a check/eCheck to clear. */
export const COUNTED = ["processing", "awaiting_payment"] as const;
const DAY = 864e5;

export const statsRange = (raw: unknown): StatsRange => STATS_RANGES.find((d) => String(d) === String(raw)) ?? 30;

/**
 * The last `days` days, today included. Days are UTC. Visits cover the whole portal; a brand
 * admin's orders, sales and access requests are only their own brand's.
 */
export async function getStats(admin: User, days: StatsRange): Promise<Stats> {
  const now = Date.now();
  const since = new Date(Math.floor(now / DAY) * DAY - (days - 1) * DAY);
  // The same stretch just before, stopping at the same time of day, so a half-finished today compares fairly.
  const prevSince = new Date(since.getTime() - days * DAY);
  const prevTo = new Date(now - days * DAY);
  const inRange = gte(pageViews.createdAt, since);
  const d = db();
  const dayOf = (at: typeof pageViews.createdAt | typeof orders.createdAt) => sql<string>`to_char(${at} at time zone 'UTC', 'YYYY-MM-DD')`;

  // A visitor hash only lives for one day, so "visitors" is the sum of daily uniques.
  const visits = (from: Date, to?: Date) => {
    const day = dayOf(pageViews.createdAt);
    return d
      .select({ day, views: count(), visitors: countDistinct(pageViews.visitor) })
      .from(pageViews)
      .where(and(gte(pageViews.createdAt, from), to ? lt(pageViews.createdAt, to) : undefined))
      .groupBy(day);
  };
  const brand = allBrands(admin) ? null : (admin.brandSlug ?? "__none__");
  const sales = (from: Date, to?: Date) => {
    const day = dayOf(orders.createdAt);
    const where = and(gte(orders.createdAt, from), to ? lt(orders.createdAt, to) : undefined, inArray(orders.status, [...COUNTED]));
    return brand === null
      ? d.select({ day, n: count(), revenue: sum(orders.total) }).from(orders).where(where).groupBy(day)
      : d.select({ day, n: countDistinct(orders.id), revenue: sum(storeOrders.subtotal) }).from(orders).innerJoin(storeOrders, and(eq(storeOrders.orderId, orders.id), eq(storeOrders.store, brand))).where(where).groupBy(day);
  };

  const [traffic, prevTraffic, sold, prevSold, [signedIn], topPages, referrers, devices, countries, audience, [requests]] = await Promise.all([
    visits(since),
    visits(prevSince, prevTo),
    sales(since),
    sales(prevSince, prevTo),
    d.select({ n: countDistinct(pageViews.userId) }).from(pageViews).where(and(inRange, isNotNull(pageViews.userId))),
    d.select({ path: pageViews.path, views: count() }).from(pageViews).where(inRange).groupBy(pageViews.path).orderBy(desc(count())).limit(10),
    d.select({ host: pageViews.referrerHost, views: count() }).from(pageViews).where(and(inRange, isNotNull(pageViews.referrerHost))).groupBy(pageViews.referrerHost).orderBy(desc(count())).limit(8),
    d.select({ device: pageViews.device, views: count() }).from(pageViews).where(inRange).groupBy(pageViews.device).orderBy(desc(count())),
    d.select({ country: pageViews.country, views: count() }).from(pageViews).where(and(inRange, isNotNull(pageViews.country))).groupBy(pageViews.country).orderBy(desc(count())).limit(8),
    d.select({ role: pageViews.role, views: count() }).from(pageViews).where(inRange).groupBy(pageViews.role),
    d.select({ n: count() }).from(accessRequests).where(and(gte(accessRequests.createdAt, since), brand === null ? undefined : eq(accessRequests.brandSlug, brand))),
  ]);

  const total = <T,>(rows: T[], of: (r: T) => number) => rows.reduce((s, r) => s + of(r), 0);
  const revenue = (r: { revenue: string | null }) => Number(r.revenue ?? 0);
  const trafficOn = new Map(traffic.map((r) => [r.day, r]));
  const soldOn = new Map(sold.map((r) => [r.day, r]));
  const roleViews = (match: (role: string | null) => boolean) => total(audience.filter((a) => match(a.role)), (a) => a.views);

  return {
    days,
    totals: {
      views: total(traffic, (r) => r.views),
      visitors: total(traffic, (r) => r.visitors),
      signedInUsers: signedIn?.n ?? 0,
      orders: total(sold, (r) => r.n),
      revenue: total(sold, revenue),
      accessRequests: requests?.n ?? 0,
    },
    previous: { views: total(prevTraffic, (r) => r.views), visitors: total(prevTraffic, (r) => r.visitors), orders: total(prevSold, (r) => r.n), revenue: total(prevSold, revenue) },
    // Every day in the range, including quiet ones.
    daily: Array.from({ length: days }, (_, i) => {
      const date = new Date(since.getTime() + i * DAY).toISOString().slice(0, 10);
      const t = trafficOn.get(date), s = soldOn.get(date);
      return { date, views: t?.views ?? 0, visitors: t?.visitors ?? 0, orders: s?.n ?? 0, revenue: s ? revenue(s) : 0 };
    }),
    topPages,
    referrers: referrers.map((r) => ({ host: r.host ?? "", views: r.views })),
    devices,
    countries: countries.map((c) => ({ country: c.country ?? "", views: c.views })),
    audience: { dealers: roleViews((r) => r === "dealer"), admins: roleViews((r) => isAdminRole(r)), anonymous: roleViews((r) => r === null) },
  };
}
