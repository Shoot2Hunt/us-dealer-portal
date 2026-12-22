import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { and, asc, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { db, dealerTiers, orders, users } from "@/lib/db";

/**
 * Dealer volume tiers. A dealer's tier comes from what they've spent on PAID
 * portal orders over the last 12 months (rolling), and gives a % off retail.
 * At checkout the dealer pays whichever is lower: the tier price or their
 * normal dealer price (Sanity fixed price or brand discount). Never stacked.
 *
 * The tiers live in Postgres (dealer_tiers) and are edited in Admin → Dealer tiers.
 * The lowest tier starts at $0, so every dealer is in a tier; a 0% tier means
 * standard dealer pricing only.
 *
 * An admin can pin a dealer to a tier (users.tier_override, Admin → Dealers). A pinned
 * dealer stays in that tier whatever they spend, until it's set back to automatic.
 */
export type Tier = {
  /** 1 for the lowest tier, counting up by minSpend. */
  level: number;
  id: string;
  name: string;
  minSpend: number;
  percentOff: number;
};

/** Used until tiers are first saved in Admin → Dealer tiers (and if the database can't be read). */
export const DEFAULT_TIERS: Tier[] = [
  { level: 1, id: "tier-1", name: "Tier 1", minSpend: 0, percentOff: 0 },
  { level: 2, id: "tier-2", name: "Tier 2", minSpend: 5_000, percentOff: 20 },
  { level: 3, id: "tier-3", name: "Tier 3", minSpend: 10_000, percentOff: 25 },
];

/** Cleared by saves in Admin → Dealer tiers, so new tiers price the next page load. */
export const TIERS_TAG = "dealer-tiers";

const loadTiers = unstable_cache(
  async (): Promise<Tier[] | null> => {
    const rows = await db().select().from(dealerTiers).orderBy(asc(dealerTiers.minSpend));
    if (!rows.length) return null;
    return rows.map((r, i) => ({ level: i + 1, id: r.id, name: r.name, minSpend: Number(r.minSpend), percentOff: Number(r.percentOff) }));
  },
  ["dealer-tiers"],
  { tags: [TIERS_TAG], revalidate: 300 },
);

/** The tiers, lowest first. Cached; de-duplicated within one page render. */
export const getTiers = cache(async (): Promise<Tier[]> => {
  try {
    return (await loadTiers()) ?? DEFAULT_TIERS;
  } catch (err) {
    console.error("Dealer tiers failed to load", err);
    return DEFAULT_TIERS;
  }
});

/** True once tiers have been saved to the database (not just the defaults). */
export async function tiersSaved(): Promise<boolean> {
  const [row] = await db().select({ id: dealerTiers.id }).from(dealerTiers).limit(1);
  return Boolean(row);
}

/** Days of order history that count toward a tier. */
export const TIER_WINDOW_DAYS = 365;

export type TierStatus = {
  /** Paid spend in the window, in dollars. */
  spend: number;
  tier: Tier | null;
  next: Tier | null;
  /** Dollars still needed to reach `next`. */
  toNext: number;
  /** Every tier, lowest first, for showing the ladder. */
  tiers: Tier[];
  /** True when an admin pinned the dealer to `tier` (next is then null). */
  manual: boolean;
};

/**
 * "processing" is the portal's fully-paid status (card captured, eCheck settled
 * or check received). Unpaid, failed, cancelled and payment-problem orders don't count,
 * nor do orders shipped on terms until their invoice is paid.
 */
const paidInWindow = () =>
  and(eq(orders.status, "processing"), eq(orders.invoiceOpen, false), gte(orders.createdAt, new Date(Date.now() - TIER_WINDOW_DAYS * 864e5)));

/**
 * `tiers` must be sorted lowest first (as getTiers returns them). `overrideId` is the
 * dealer's pinned tier, if any; an id that no longer matches a tier is ignored.
 */
export function tierForSpend(spend: number, tiers: Tier[], overrideId?: string | null): TierStatus {
  const pinned = overrideId ? tiers.find((t) => t.id === overrideId) : undefined;
  if (pinned) return { spend, tier: pinned, next: null, toNext: 0, tiers, manual: true };
  const tier = [...tiers].reverse().find((t) => spend >= t.minSpend) ?? null;
  const next = tiers.find((t) => spend < t.minSpend) ?? null;
  // Round up to whole dollars so $19,999.99 shows "$1 more", not "$0 more".
  return { spend, tier, next, toNext: next ? Math.max(1, Math.ceil(next.minSpend - spend)) : 0, tiers, manual: false };
}

/** One dealer's tier. Cached per request, since pricing asks for it more than once. */
export const getTierStatus = cache(async (userId: string): Promise<TierStatus> => {
  const [tiers, [row], [user]] = await Promise.all([
    getTiers(),
    db()
      .select({ total: sum(orders.total) })
      .from(orders)
      .where(and(eq(orders.userId, userId), paidInWindow())),
    db().select({ tierOverride: users.tierOverride }).from(users).where(eq(users.id, userId)),
  ]);
  return tierForSpend(Number(row?.total ?? 0), tiers, user?.tierOverride);
});

/** Tiers for many dealers at once (admin Dealers page). */
export async function getTierStatuses(userIds: string[]): Promise<Map<string, TierStatus>> {
  const tiers = await getTiers();
  if (!userIds.length) return new Map();
  const [rows, overrides] = await Promise.all([
    db()
      .select({ userId: orders.userId, total: sql<string>`sum(${orders.total})` })
      .from(orders)
      .where(and(inArray(orders.userId, userIds), paidInWindow()))
      .groupBy(orders.userId),
    db().select({ id: users.id, tierOverride: users.tierOverride }).from(users).where(inArray(users.id, userIds)),
  ]);
  const spend = new Map(rows.map((r) => [r.userId, Number(r.total ?? 0)]));
  const pinned = new Map(overrides.map((u) => [u.id, u.tierOverride]));
  return new Map(userIds.map((id) => [id, tierForSpend(spend.get(id) ?? 0, tiers, pinned.get(id))]));
}

/** One tier as typed into the admin form. */
export type TierInput = { id?: string; name: string; minSpend: number; percentOff: number };

/**
 * Check and tidy the tiers from Admin → Dealer tiers: 1–20 tiers, each with a name, a
 * spend of $0 or more and a % off of 0–100, no repeated names or spends, and the lowest at $0.
 */
export function cleanTiers(input: TierInput[]): { tiers: Required<TierInput>[] } | { error: string } {
  if (!input.length) return { error: "Add at least one tier." };
  if (input.length > 20) return { error: "Keep it to 20 tiers or fewer." };
  const tiers: Required<TierInput>[] = [];
  for (const [i, t] of input.entries()) {
    const name = String(t.name ?? "").trim().replace(/\s+/g, " ");
    const label = name || `Tier row ${i + 1}`;
    if (!name) return { error: `${label}: enter a name.` };
    if (name.length > 40) return { error: `${label}: keep the name to 40 characters.` };
    if (!Number.isFinite(t.minSpend) || t.minSpend < 0 || t.minSpend > 100_000_000) return { error: `${label}: enter a spend of $0 or more.` };
    if (!Number.isFinite(t.percentOff) || t.percentOff < 0 || t.percentOff > 100) return { error: `${label}: % off must be between 0 and 100.` };
    const id = typeof t.id === "string" && /^[a-z0-9-]{1,64}$/.test(t.id) ? t.id : crypto.randomUUID();
    tiers.push({ id, name, minSpend: Math.round(t.minSpend * 100) / 100, percentOff: Math.round(t.percentOff * 100) / 100 });
  }
  tiers.sort((a, b) => a.minSpend - b.minSpend);
  if (tiers[0]!.minSpend !== 0) return { error: "The lowest tier must start at $0, so every dealer has a tier." };
  const names = new Set<string>();
  for (const [i, t] of tiers.entries()) {
    if (names.has(t.name.toLowerCase())) return { error: `Two tiers are named "${t.name}". Give each tier its own name.` };
    names.add(t.name.toLowerCase());
    if (i > 0 && tiers[i - 1]!.minSpend === t.minSpend) return { error: `Two tiers start at $${t.minSpend.toLocaleString()}. Give each tier its own spend.` };
  }
  return { tiers };
}

/** Replace every tier with `tiers` in one go (cleaned by cleanTiers first). */
export async function saveTiers(tiers: Required<TierInput>[]) {
  const ids = tiers.map((t) => t.id);
  const now = new Date();
  await db().batch([
    ids.length
      ? db().delete(dealerTiers).where(sql`${dealerTiers.id} not in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`)
      : db().delete(dealerTiers),
    db()
      .insert(dealerTiers)
      .values(tiers.map((t) => ({ ...t, updatedAt: now })))
      .onConflictDoUpdate({
        target: dealerTiers.id,
        set: { name: sql`excluded.name`, minSpend: sql`excluded.min_spend`, percentOff: sql`excluded.percent_off`, updatedAt: now },
      }),
  ]);
}
