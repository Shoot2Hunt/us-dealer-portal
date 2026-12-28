import type { CatalogItem } from "@/lib/catalog";
import { applyFilters, DEFAULT_FILTERS } from "@/app/(site)/(portal)/inventory/filters";

/** One line in the header search's dropdown: a product, on the option that matched best. */
export type Suggestion = { item: CatalogItem; href: string; /** How many of its options matched. */ options: number };

/** Lower is better: exact SKU, then SKU or name starting with the text, a word in the name, anything else. */
function rank(i: CatalogItem, q: string): number {
  const name = i.name.toLowerCase();
  const sku = i.sku?.toLowerCase() ?? "";
  if (sku === q) return 0;
  if (sku.startsWith(q) || name.startsWith(q)) return 1;
  if (name.includes(` ${q}`)) return 2;
  return name.includes(q) ? 3 : 4;
}

/**
 * Products matching what's typed, best first, each listed once however many options it has.
 * Matches the same way as the inventory page, so "See all results" never disagrees.
 */
export function suggestItems(items: CatalogItem[], query: string, limit = 6): Suggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const products = new Map<string, { item: CatalogItem; rank: number; options: number }>();
  for (const item of applyFilters(items, { ...DEFAULT_FILTERS, q })) {
    const key = `${item.store}:${item.productId}`;
    const r = rank(item, q);
    const cur = products.get(key);
    if (!cur) products.set(key, { item, rank: r, options: 1 });
    else {
      cur.options++;
      if (r < cur.rank || (r === cur.rank && item.inStock && !cur.item.inStock)) Object.assign(cur, { item, rank: r });
    }
  }
  return [...products.values()]
    .sort((a, b) => a.rank - b.rank || Number(b.item.inStock) - Number(a.item.inStock)) // ties keep the catalog's order
    .slice(0, limit)
    .map(({ item, options }) => ({ item, options, href: `/inventory/${item.store}/${item.productId}${item.variationId ? `?v=${item.variationId}` : ""}` }));
}
