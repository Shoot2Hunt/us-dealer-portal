import { inScope, isCurrent } from "@/lib/pricing";

/** The promotions editor (/admin/promotions): plain data and pure functions, for server and browser. */

/** A promotion as the admin data API returns it (src/lib/admin-data). Dates are ISO strings. */
export type PromotionRecord = {
  id: string;
  title: string;
  active: boolean;
  summary: string | null;
  imageUrl: string | null;
  startsAt: string | null;
  endsAt: string | null;
  percentOff: number | null;
  brands: string[];
  categories: string[];
  skus: string[];
  sortOrder: number;
  updatedAt?: string;
};

/** One catalog item, with just what the editor needs to pick products and count what's covered. */
export type PickItem = { store: string; productId: number; name: string; sku: string | null; categories: string[] };

export type PromotionStatus = "running" | "scheduled" | "ended" | "off";

export function promotionStatus(p: Pick<PromotionRecord, "active" | "startsAt" | "endsAt">, now = Date.now()): PromotionStatus {
  if (!p.active) return "off";
  if (p.endsAt && Date.parse(p.endsAt) <= now) return "ended";
  return isCurrent(p.startsAt, null, now) ? "running" : "scheduled";
}

/** How many products (options counted once) these limits cover, by the same rule that sets prices. */
export function productsCovered(items: PickItem[], scope: { brands: string[]; categories: string[]; skus: string[] }): number {
  return new Set(items.filter((i) => inScope(scope, i)).map((i) => `${i.store}:${i.productId}`)).size;
}

/** ISO → what <input type="datetime-local"> takes, in the browser's own time zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The other way round. Empty = no date. */
export const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);
