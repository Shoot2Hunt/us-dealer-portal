import { requireUser } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalog";
import Link from "next/link";
import { getSiteSettings } from "@/sanity/content";
import { getCatalogSettings, getPromotions } from "@/lib/portal-data";
import { isCurrent } from "@/lib/pricing";
import { getTierStatus } from "@/lib/tiers";
import { TierProgress } from "@/components/tier-progress";
import { InventoryTable } from "./inventory-table";
import { cookies } from "next/headers";
import { DEFAULT_LIST, getSavedState } from "@/lib/saved-items";
import { SavedListsProvider } from "@/components/saved-lists";
import { WatchProvider } from "@/components/watch-button";
import { watchedKeys } from "@/lib/stock-alerts";

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const [user, sp] = await Promise.all([requireUser(), searchParams]);
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
  const [items, s, tier, promos, saved, watched, site] = await Promise.all([
    getCatalog(user),
    getSiteSettings(),
    user.role === "dealer" ? getTierStatus(user.id) : null,
    getPromotions(),
    // The hearts: the dealer's lists and what's in them. Never fatal to the page.
    getSavedState(user.id).catch(() => ({ lists: [DEFAULT_LIST], saved: {} })),
    // The watch icons on out-of-stock items: pending back-in-stock alerts.
    watchedKeys(user.id).catch(() => []),
    getCatalogSettings(),
  ]);
  // Grid or list, remembered from the dealer's last choice (set by the toggle).
  const savedView = (await cookies()).get("inventory_view")?.value === "grid" ? "grid" : "list";
  const running = promos.filter((p) => isCurrent(p.startsAt, p.endsAt));
  return (
    <div className="space-y-6">
      {running.length > 0 && (
        <Link
          href="/promotions"
          className="group flex animate-fade-up items-center gap-3 overflow-hidden rounded-lg bg-linear-to-r from-red-600 to-accent px-4 py-3 text-sm text-white shadow-md shadow-red-900/10 transition hover:shadow-lg"
        >
          <span className="icon-[lucide--badge-percent] h-6 w-6 shrink-0 animate-pulse" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <strong className="font-display">{running.length === 1 ? running[0]!.title : `${running.length} promotions running`}</strong>
            <span className="block truncate text-white/85">
              {running.map((p) => (p.percentOff ? `${p.title}: ${p.percentOff}% off` : p.title)).join(" · ")}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
            See deals <span className="icon-[lucide--arrow-right] h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </span>
        </Link>
      )}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Inventory</h1>
        {s.welcomeMessage && <p className="mt-1 text-sm text-muted">{s.welcomeMessage}</p>}
      </div>
      {tier && <TierProgress status={tier} />}
      <SavedListsProvider initial={saved}>
        <WatchProvider initial={watched}>
          <InventoryTable initial={{ items, at: new Date().toISOString() }} query={query} savedView={savedView} hideBackorder={site.hideBackorder} />
        </WatchProvider>
      </SavedListsProvider>
    </div>
  );
}
