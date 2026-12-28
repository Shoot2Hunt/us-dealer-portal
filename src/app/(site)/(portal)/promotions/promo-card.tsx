import Link from "next/link";
import type { Promotion } from "@/lib/portal-data";
import { isCurrent } from "@/lib/pricing";
import { BRANDS } from "@/lib/brands";
import { categoryLabel } from "../inventory/filters";

const BRAND_NAMES: Record<string, string> = Object.fromEntries(BRANDS.map((b) => [b.key, b.name]));

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** "Ends in 3 days", "Starts Dec 1, 2026"… Worked out per request, outside render. */
export function promoTiming(p: Promotion): { running: boolean; label: string | null; urgent: boolean } {
  const now = Date.now();
  if (!isCurrent(p.startsAt, null, now)) return { running: false, label: `Starts ${fmtDate(p.startsAt!)}`, urgent: false };
  if (!p.endsAt) return { running: true, label: null, urgent: false };
  const ms = Date.parse(p.endsAt) - now;
  const days = Math.floor(ms / 864e5);
  const hours = Math.max(1, Math.ceil(ms / 36e5));
  return { running: true, label: days >= 1 ? `Ends in ${days} day${days === 1 ? "" : "s"} · ${fmtDate(p.endsAt)}` : `Ends in ${hours} hour${hours === 1 ? "" : "s"}`, urgent: days < 3 };
}

/** Inventory link pre-filtered to what the promotion covers. */
function shopLink(p: Promotion) {
  const q = new URLSearchParams();
  if (p.brands.length) q.set("brand", p.brands.join(","));
  if (p.categories.length) q.set("cat", p.categories.join(","));
  if (p.percentOff > 0) q.set("sale", "1");
  const s = q.toString();
  return `/inventory${s ? `?${s}` : ""}`;
}

/** One promotion, as dealers see it. Also the live preview in the editor (/admin/promotions). */
export function PromoCard({ promo: p, timingLabel, urgent, index, upcoming, editHref }: { promo: Promotion; timingLabel: string | null; urgent: boolean; index: number; upcoming?: boolean; /** Admins only. */ editHref?: string }) {
  const covers = [
    ...p.brands.map((b) => BRAND_NAMES[b] ?? b),
    ...p.categories.map(categoryLabel),
    ...(p.skus.length ? [`${p.skus.length} selected item${p.skus.length === 1 ? "" : "s"}`] : []),
  ];
  return (
    <article
      style={{ animationDelay: `${Math.min(index, 6) * 70}ms` }}
      // Running promotions: the whole card is clickable (the "Shop" link stretches over it), so
      // it lifts on hover. Upcoming ones aren't clickable, so they don't react to hover.
      className={`relative flex animate-fade-up flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-sm ${upcoming ? "opacity-80" : "group cursor-pointer transition duration-200 hover:-translate-y-1 hover:shadow-lg"}`}
    >
      <div className="relative aspect-[2.4/1] overflow-hidden bg-linear-to-br from-ink via-ink-soft to-header-end">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${p.imageUrl}?w=1200&auto=format`} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <span className="icon-[lucide--badge-percent] h-16 w-16 text-white/20" aria-hidden="true" />
          </div>
        )}
        {p.percentOff > 0 && (
          <span className="absolute left-4 top-4 rounded-lg bg-red-600 px-3 py-1.5 font-display text-2xl font-black text-white shadow-lg shadow-red-900/30">
            {p.percentOff}% OFF
          </span>
        )}
        {editHref && (
          // Above the stretched "Shop" link, which covers the whole card.
          <Link href={editHref} aria-label={`Edit ${p.title}`} className="absolute right-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-md bg-surface px-2.5 py-1.5 text-xs font-semibold text-fg shadow-md transition hover:text-accent">
            <span className="icon-[lucide--pencil] h-3.5 w-3.5" aria-hidden="true" /> Edit
          </Link>
        )}
        {timingLabel && (
          <span className={`absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold backdrop-blur ${urgent ? "bg-amber-400 text-ink" : "bg-black/50 text-white"}`}>
            <span className="icon-[lucide--clock] h-3.5 w-3.5" aria-hidden="true" /> {timingLabel}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <h3 className="text-xl font-bold">{p.title}</h3>
        {p.summary && <p className="whitespace-pre-line text-sm text-muted">{p.summary}</p>}
        {covers.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {covers.map((c) => <span key={c} className="badge bg-panel text-fg">{c}</span>)}
          </div>
        )}
        {!upcoming && (
          <Link href={shopLink(p)} className="btn-accent mt-auto self-start after:absolute after:inset-0 after:content-['']">
            Shop the {p.percentOff > 0 ? "sale" : "promotion"} <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  );
}
