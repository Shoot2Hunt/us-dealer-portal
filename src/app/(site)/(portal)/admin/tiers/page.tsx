import { and, eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { requireCapability } from "@/lib/auth/session";
import { getTiers, getTierStatuses, tiersSaved, TIER_WINDOW_DAYS } from "@/lib/tiers";
import { TiersForm } from "./tiers-form";

export const metadata = { title: "Dealer tiers" };

/**
 * Admin → Dealer tiers: the spend levels and % off retail for dealer volume tiers
 * (src/lib/tiers.ts), with how many active dealers are in each tier right now.
 */
export default async function TiersPage() {
  await requireCapability("tiers.manage");
  const [tiers, saved, dealers] = await Promise.all([
    getTiers(),
    tiersSaved().catch(() => false),
    db().select({ id: users.id }).from(users).where(and(eq(users.role, "dealer"), eq(users.status, "active"))),
  ]);
  const statuses = await getTierStatuses(dealers.map((d) => d.id));
  const counts: Record<string, number> = {};
  for (const s of statuses.values()) if (s.tier) counts[s.tier.id] = (counts[s.tier.id] ?? 0) + 1;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dealer tiers</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Dealers move up automatically based on what they&apos;ve paid for portal orders in the last{" "}
          {TIER_WINDOW_DAYS === 365 ? "12 months" : `${TIER_WINDOW_DAYS} days`}. Each tier gets a % off retail. Dealers always pay
          the lower of their tier price and their regular dealer price, never both. A tier at 0% means standard dealer pricing.
        </p>
      </div>
      {!saved && (
        <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          These are the starting tiers. They haven&apos;t been saved to the database yet; saving below stores them there.
        </p>
      )}
      <TiersForm
        initial={tiers.map((t) => ({ id: t.id, name: t.name, minSpend: String(t.minSpend), percentOff: String(t.percentOff) }))}
        counts={counts}
      />
    </div>
  );
}
